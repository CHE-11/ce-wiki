//! The window's side of ce-wiki's agent service. It prepares a turn, sends it to the daemon and
//! follows the events. The daemon keeps going when nobody follows, so a turn can be joined again.
use super::backend::{AgentBackend, Chat};
use super::*;
use crate::agent_permissions::Memory;
use crate::daemon::client::Client;
use crate::daemon::driver::Spec;
use crate::daemon::turn::{Finished, Status};
use crate::daemon::{PROTOCOL, launch};
use chats::Owner;
use host::Rules;
use std::sync::Condvar;
use std::sync::atomic::AtomicBool;

const CALL_WAIT: Duration = Duration::from_secs(30);
const MODELS_WAIT: Duration = Duration::from_secs(90);
const TEMPORARY: &str = "once-";
const LOST: &str = "ce-wiki's agents stopped before this reply was finished. Your message was not sent again.";
/// Enough for turns that ended just before someone joined them.
const ENDED_KEPT: usize = 32;

/// Everything received about one turn. Following it again starts at the beginning.
#[derive(Default)]
struct Stream {
    events: Vec<Arc<Value>>,
    /// Raised by each new follower, so the one before it stops.
    follower: u64,
    ended: bool,
    lost: bool,
}

#[derive(Default)]
struct Link {
    client: Option<Arc<Client>>,
    streams: HashMap<String, Stream>,
    ended: std::collections::VecDeque<String>,
    epoch: String,
    seq: u64,
}

static LINK: Mutex<Option<Link>> = Mutex::new(None);
static CHANGED: Condvar = Condvar::new();
/// One connection attempt at a time. Never held together with `LINK` while waiting for the daemon.
static CONNECTING: Mutex<()> = Mutex::new(());
static CLOSING: AtomicBool = AtomicBool::new(false);

fn with_link<T>(run: impl FnOnce(&mut Link) -> T) -> T {
    run(LINK.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_default())
}

/// Lets the question, task and usage tools find the chat a call came from.
pub(super) struct Registered(String);

impl Registered {
    pub(super) fn new(request: &PromptRequest) -> Self {
        running_lock().insert(request.turn_id.clone(), super::Running {
            cancelled: false,
            project: request.project.clone(), agent: request.agent.clone(), session: request.session.clone(),
            task_tool_seen_at: None, task_usage: Arc::new(()),
        });
        if request.allow_all {
            super::note_allow_all_chat(&request.project, &request.agent, &request.session);
        }
        Self(request.turn_id.clone())
    }
}

impl Drop for Registered {
    fn drop(&mut self) {
        running_lock().remove(&self.0);
        super::clear_allow_all_turn(&self.0);
        pending_permissions().lock().unwrap_or_else(|e| e.into_inner()).remove(&self.0);
        crate::agent_questions::cancel_for_turn(&self.0);
    }
}

pub(crate) fn home() -> PathBuf {
    crate::app_settings::state_folder().join("daemon")
}

fn received(epoch: &str, event: Option<Value>) {
    with_link(|link| {
        let Some(event) = event else {
            // The followers reconnect. Until then nothing else arrives.
            if link.epoch == epoch {
                link.client = None;
            }
            return;
        };
        let seq = event["seq"].as_u64().unwrap_or(0);
        if link.epoch != epoch || seq <= link.seq {
            return;
        }
        link.seq = seq;
        let Some(turn) = event["turn"].as_str().map(str::to_owned) else { return };
        let ended = event["event"] == "finished";
        let stream = link.streams.entry(turn.to_owned()).or_default();
        stream.events.push(Arc::new(event));
        if ended {
            stream.ended = true;
            link.ended.push_back(turn);
            while link.ended.len() > ENDED_KEPT {
                if let Some(old) = link.ended.pop_front() {
                    link.streams.remove(&old);
                }
            }
        }
    });
    CHANGED.notify_all();
}

/// Reads events from one connection. The epoch is known only after the greeting.
fn connect(start: bool) -> Result<Client, String> {
    let known: Arc<OnceLock<String>> = Arc::default();
    let name = known.clone();
    let on_event = move |event: Option<Value>| {
        if let Some(epoch) = name.get() {
            received(epoch, event);
        }
    };
    let client = if start {
        let exe = std::env::current_exe().map_err(|error| error.to_string())?;
        launch::ensure(&home(), &exe, on_event)?
    } else {
        Client::connect(&home(), on_event)?
    };
    let _ = known.set(client.hello().epoch.clone());
    Ok(client)
}

/// Connects, replacing a daemon of another build when it has nothing to do.
fn client(start: bool) -> Result<Arc<Client>, String> {
    let current = || with_link(|link| link.client.clone().filter(|client| client.alive()));
    if let Some(client) = current() {
        return Ok(client);
    }
    let _connecting = CONNECTING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(client) = current() {
        return Ok(client);
    }
    if CLOSING.load(Ordering::SeqCst) {
        return Err("ce-wiki is closing.".into());
    }
    let mut client = connect(start)?;
    let build = std::env::current_exe().map_err(|error| error.to_string()).and_then(|exe| launch::build_id(&exe))?;
    if start && client.hello().build != build {
        // Refused while a turn runs. The old daemon then stays until the next idle connection.
        if client.call(json!({"op": "shutdown"}), CALL_WAIT).is_ok() {
            let end = Instant::now() + Duration::from_secs(25);
            while client.alive() && Instant::now() < end {
                std::thread::sleep(Duration::from_millis(50));
            }
            drop(client);
            client = connect(true)?;
        }
    }
    let hello = client.hello().clone();
    if hello.protocol != PROTOCOL {
        return Err("Agents from another version of ce-wiki are still working. Wait for them, or stop them in Settings > Agents.".into());
    }
    let client = Arc::new(client);
    let after = with_link(|link| {
        if link.epoch != hello.epoch {
            // Its predecessor is gone, and so is everything that it was doing.
            for stream in link.streams.values_mut().filter(|stream| !stream.ended) {
                stream.lost = true;
            }
            link.epoch = hello.epoch.clone();
            link.seq = 0;
        }
        link.client = Some(client.clone());
        link.seq
    });
    CHANGED.notify_all();
    client.call(json!({"op": "subscribe", "epoch": hello.epoch, "after": after}), CALL_WAIT)?;
    Ok(client)
}

fn call(message: Value) -> Result<Value, String> {
    client(false)?.call(message, CALL_WAIT)
}

/// Starts the daemon while the user is still typing.
fn warm() {
    std::thread::spawn(|| {
        if let Err(error) = client(true) {
            eprintln!("{error}");
        }
    });
}

/// Ends the daemon and every agent in it. The next message starts a new one.
pub fn stop() -> Result<(), String> {
    let client = match with_link(|link| link.client.clone().filter(|client| client.alive())) {
        Some(client) => client,
        None => match Client::connect(&home(), |_| {}) {
            Ok(client) => Arc::new(client),
            Err(_) => return Ok(()),
        },
    };
    client.call(json!({"op": "shutdown", "force": true}), CALL_WAIT)?;
    let end = Instant::now() + Duration::from_secs(25);
    while client.alive() {
        if Instant::now() >= end {
            return Err("The agents did not stop in time.".into());
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    Ok(())
}

static CLOSE_KEEP: Mutex<Option<bool>> = Mutex::new(None);

fn take_close_keep() -> Option<bool> {
    CLOSE_KEEP.lock().unwrap_or_else(|error| error.into_inner()).take()
}

/// The window is closing. `keep` leaves the running turns to the daemon.
pub(crate) fn shutdown(keep: bool) {
    let keep = take_close_keep().unwrap_or(keep);
    CLOSING.store(true, Ordering::SeqCst);
    if !keep && let Err(error) = stop() {
        eprintln!("{error}");
    }
    with_link(|link| link.client.take());
}

/// A turn that runs without a follower, for example after the window restarted.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningTurn {
    turn_id: String,
    project: String,
    agent: String,
    session: String,
    record_id: String,
    prompt: String,
    work_mode: Option<String>,
    started_at: u64,
}

fn started(turn: &str) -> Option<(Rules, String, u64)> {
    let event = with_link(|link| link.streams.get(turn)?.events.iter().find(|event| event["event"] == "started").cloned())?;
    Some((Rules::read(&event["data"]["rules"]).ok()?, event["chat"].as_str()?.to_owned(), event["data"]["at"].as_u64().unwrap_or(0)))
}

/// Never starts the daemon. Without one, nothing is running.
pub fn running_turns() -> Vec<RunningTurn> {
    let Ok(status) = call(json!({"op": "status"})) else { return Vec::new() };
    status["turns"].as_array().into_iter().flatten().filter_map(|row| {
        // A step of Cheap or Swarm. Whatever led it is gone.
        if row["chat"].as_str()?.starts_with(TEMPORARY) { return None; }
        let turn = row["turn"].as_str()?;
        // The replayed events can still be on their way.
        let end = Instant::now() + Duration::from_secs(2);
        let (rules, chat, started_at) = loop {
            match started(turn) {
                Some(found) => break found,
                None if Instant::now() >= end => return None,
                None => std::thread::sleep(Duration::from_millis(20)),
            }
        };
        let request = rules.request;
        Some(RunningTurn {
            turn_id: turn.to_owned(), record_id: chat, project: request.project, agent: request.agent,
            session: request.session, prompt: request.prompt, work_mode: request.work_mode, started_at,
        })
    }).collect()
}

/// Follows a turn that is already running. Every event since its start is shown again.
pub(crate) fn join(app: &AppHandle, turn: &str) -> Result<TurnResult, String> {
    client(false)?;
    let (rules, ..) = started(turn).ok_or("That turn has ended. Reopen the chat to see its reply.")?;
    let _registered = Registered::new(&rules.request);
    follow(app, &rules.request)
}

/// Ends the follower that a reload left behind, so the same window can join the turn again.
pub(crate) fn take_over(turn: &str) {
    with_link(|link| if let Some(stream) = link.streams.get_mut(turn) { stream.follower += 1 });
    CHANGED.notify_all();
}

/// The request that a running turn was started with, for the window that joins it.
pub(crate) fn request_of(turn: &str) -> Option<PromptRequest> {
    client(false).ok()?;
    started(turn).map(|(rules, ..)| rules.request)
}

pub(super) fn open_chat(project: &str, agent: &str, name: &str) -> Option<AgentSession> {
    host::supports(agent).then(|| chats::find(&Owner::Daemon.dir(), project, agent, name)).flatten()
}

pub(super) fn create_chat(project: &str, agent: &str, name: &str) -> Result<AgentSession, String> {
    validate_token(name, "session name")?;
    let chat = chats::create(Owner::Daemon, &Owner::Daemon.dir(), project, agent, name)?;
    crate::project_identity::remember_chat(project, &chat.record_id)?;
    warm();
    Ok(chat)
}

#[cfg(test)]
/// The daemon keeps idle providers in `open` after their turns finish.
fn active_chat_ids(status: &Value) -> impl Iterator<Item = &str> {
    status["turns"].as_array().into_iter().flatten().filter_map(|turn| turn["chat"].as_str())
}

#[test]
fn only_active_turns_count_as_running_chats() {
    let status = json!({"turns": [{"chat": "chat-busy", "turn": "turn-1"}], "open": ["chat-idle"]});
    assert_eq!(active_chat_ids(&status).collect::<Vec<_>>(), ["chat-busy"]);
    let finished = json!({"turns": [], "open": ["chat-busy", "chat-idle"]});
    assert_eq!(active_chat_ids(&finished).next(), None);
}

/// Passes the user's choice on. The daemon applies it once, whoever answers first.
pub(super) fn permission(turn: &str, id: &str, choice: &str) -> Result<(), String> {
    call(json!({"op": "permission", "turn": turn, "request": id, "choice": choice})).map(drop)
}

fn emit(app: &AppHandle, request: &PromptRequest, message: Value) {
    let _ = crate::windows::emit_turn(app, &request.turn_id, "agent-event", AgentEvent { turn_id: &request.turn_id, message });
}

fn session_update(update: &Value) -> Value {
    json!({"method": "session/update", "params": {"update": update}})
}

fn clear_permission(app: &AppHandle, turn: &str, id: &Value) {
    let mut pending = pending_permissions().lock().unwrap_or_else(|e| e.into_inner());
    if pending.get(turn).is_some_and(|known| *id == known.request_id.as_str()) {
        pending.remove(turn);
    }
    drop(pending);
    let _ = crate::windows::emit_turn(app, turn, "agent-permission-cleared", json!({"requestId": id}));
}

/// Follows one turn of the daemon.
struct View<'a> {
    app: &'a AppHandle,
    request: &'a PromptRequest,
}

impl View<'_> {
    fn emit(&mut self, message: Value) {
        let app = self.app;
        note_tool_events(&self.request.turn_id, &message);
        emit(app, self.request, message);
    }

    /// Shows one event of the turn. Returns its result when it was the last one.
    fn show(&mut self, event: &Value, answered: &HashSet<String>) -> Option<Finished> {
        let (request, turn, data) = (self.request, &self.request.turn_id, &event["data"]);
        let open = !answered.contains(data["id"].as_str().unwrap_or_default());
        match event["event"].as_str().unwrap_or_default() {
            "finished" => return Some(serde_json::from_value(data.clone()).unwrap_or_else(|error| crate::daemon::turn::failed(error.to_string()))),
            "update" => self.emit(session_update(data)),
            "waiting" => self.emit(session_update(&drivers::say("agent_thought_chunk", checkout::WAITING))),
            "permission" if open => {
                let app = self.app;
                let id = data["id"].as_str().unwrap_or_default().to_owned();
                if super::allow_all_active(Some(turn), &request.project, Some(&request.agent), Some(&request.session)) {
                    let _ = permission(self.request.turn_id.as_str(), &id, "once");
                    return None;
                }
                let rule = serde_json::from_value(data["rule"].clone()).unwrap_or_default();
                pending_permissions().lock().unwrap_or_else(|e| e.into_inner()).insert(turn.clone(), PendingPermission {
                    request_id: id.clone(), project: request.project.clone(), rule,
                });
                self.emit(json!({"method": "session/request_permission", "params": {"toolCall": data["call"]}}));
                let _ = crate::windows::emit_turn(app, turn, "agent-permission-request", json!({
                    "turnId": turn, "requestId": id, "toolCall": data["call"], "prompt": data["preview"],
                    "reason": data["reason"].as_str().filter(|text| !text.is_empty()).unwrap_or("Provider request"),
                }));
            }
            "permissionCleared" => clear_permission(self.app, turn, &data["id"]),
            "question" if open => {
                let owner = QuestionOwner {
                    project: request.project.clone(), agent: request.agent.clone(), session: request.session.clone(), turn_id: turn.clone(),
                };
                let (id, body, source) = (data["id"].clone(), data["body"].clone(), self.request.turn_id.as_str().to_owned());
                // The user can take an hour to answer, so this waits on its own thread.
                std::thread::spawn(move || {
                    let answers = crate::agent_questions::ask_turn(&owner, &body);
                    // The window closed or followed the turn again. The question stays open in the daemon.
                    if CLOSING.load(Ordering::SeqCst) || matches!(&answers, Err(error) if error == crate::agent_questions::WITHDRAWN) {
                        return;
                    }
                    let _ = call(json!({"op": "question", "turn": source, "request": id, "answers": answers.ok()}));
                });
            }
            "questionCleared" => crate::agent_questions::withdraw(turn),
            _ => {}
        }
        None
    }

    fn watch(&mut self) -> Result<Finished, String> {
        let turn = self.request.turn_id.as_str();
        let me = with_link(|link| {
            let stream = link.streams.entry(turn.to_owned()).or_default();
            stream.follower += 1;
            stream.follower
        });
        CHANGED.notify_all();
        let mut seen = 0;
        let mut stopped = false;
        let finished = loop {
            let next = {
                let guard = LINK.lock().unwrap_or_else(|e| e.into_inner());
                let look = |link: &Link| {
                    let Some(stream) = link.streams.get(turn) else { return Next::Lost };
                    if stream.follower != me { return Next::Replaced; }
                    if stream.events.len() > seen { return Next::Events(stream.events[seen..].to_vec()); }
                    if stream.lost { return Next::Lost; }
                    if link.client.is_none() { Next::Disconnected } else { Next::Quiet }
                };
                match guard.as_ref().map_or(Next::Lost, look) {
                    Next::Quiet => {
                        let (guard, _) = CHANGED.wait_timeout(guard, Duration::from_millis(50)).unwrap_or_else(|e| e.into_inner());
                        guard.as_ref().map_or(Next::Lost, look)
                    }
                    next => next,
                }
            };
            match next {
                Next::Events(events) => {
                    seen += events.len();
                    // After a restart, skip what the user has already answered.
                    let answered: HashSet<String> = events.iter()
                        .filter(|event| matches!(event["event"].as_str(), Some("permissionCleared" | "questionCleared")))
                        .filter_map(|event| event["data"]["id"].as_str().map(str::to_owned)).collect();
                    let result = events.iter().find_map(|event| self.show(event, &answered));
                    if let Some(finished) = result {
                        break finished;
                    }
                }
                Next::Quiet => {}
                Next::Replaced => return Err("This turn is shown elsewhere now.".into()),
                Next::Lost => break crate::daemon::turn::failed(LOST.into()),
                Next::Disconnected if CLOSING.load(Ordering::SeqCst) => return Err("ce-wiki is closing.".into()),
                // Only look for the daemon that has this turn. A new one would not know it.
                Next::Disconnected => if let Err(error) = client(false) {
                    if crate::daemon::client::Client::connect(&home(), |_| {}).is_err() && !daemon_exists() {
                        emit_log(AgentRuntime::Daemon, turn, "ce-wiki", error);
                        break crate::daemon::turn::failed(LOST.into());
                    }
                    std::thread::sleep(Duration::from_millis(100));
                },
            }
            let stop = || prompt_stop::stopped() || running_lock().get(&self.request.turn_id).is_some_and(|run| run.cancelled);
            if !stopped && stop() && !CLOSING.load(Ordering::SeqCst) {
                stopped = call(json!({"op": "cancel", "turn": turn})).is_ok();
            }
        };
        clear_permission(self.app, &self.request.turn_id, &Value::Null);
        if finished.usage.is_object() {
            self.emit(json!({"result": {"stopReason": finished.stop_reason, "usage": finished.usage}}));
        }
        emit_log(AgentRuntime::Daemon, &self.request.turn_id, "ce-wiki", format!("← {}", finished.message.as_deref().unwrap_or(match finished.status {
            Status::Done => "done", _ => "cancelled",
        })));
        Ok(finished)
    }
}

enum Next {
    Events(Vec<Arc<Value>>),
    Quiet,
    Disconnected,
    Replaced,
    Lost,
}

/// Shows a turn in its chat until it ends.
fn follow(app: &AppHandle, request: &PromptRequest) -> Result<TurnResult, String> {
    let finished = View { app, request }.watch()?;
    let status = match finished.status {
        Status::Done => TurnStatus::Done,
        Status::Error => TurnStatus::Error,
        Status::Timeout => TurnStatus::Timeout,
        Status::Cancelled => TurnStatus::Cancelled,
    };
    Ok(TurnResult {
        turn_id: request.turn_id.clone(),
        code: Some(match status { TurnStatus::Done => 0, TurnStatus::Cancelled => 130, _ => 1 }),
        status, stop_reason: finished.stop_reason, record_id: None, message: finished.message, stderr: String::new(), argv: Vec::new(),
    })
}

/// True while a process still owns the daemon's address, for example when all its connections are taken.
fn daemon_exists() -> bool {
    let address = crate::daemon::transport::address(&home(), "control");
    crate::daemon::transport::Stream::connect(&address).is_ok()
}

fn named(value: &Option<String>) -> Option<String> {
    value.as_deref().map(str::trim).filter(|text| !text.is_empty()).map(str::to_owned)
}

/// The provider's own limits for a mode. Nothing it does not know may write.
pub(super) fn access_name(request: &PromptRequest) -> &'static str {
    match request.permission_mode.as_str() {
        "full-access" => "full",
        "edit-project-ask" | "read-anywhere-edit-project" => "edit",
        "policy" => "policy",
        _ => "read",
    }
}

/// Splits a prompt with ACP attachment blocks into text and images.
fn split_prompt(request: &PromptRequest) -> Result<(String, Vec<Value>), String> {
    if request.attachments.is_empty() {
        return Ok((request.prompt.clone(), Vec::new()));
    }
    let blocks: Vec<Value> = serde_json::from_str(&request.prompt).map_err(|e| e.to_string())?;
    let mut text = Vec::new();
    let mut images = Vec::new();
    for mut block in blocks {
        match block["type"].as_str() {
            Some("image") => images.push(json!({"data": block["data"].take(), "mimeType": block["mimeType"].take()})),
            Some("text") => text.extend(block["text"].as_str().map(str::to_owned)),
            // A video is already named in the text.
            _ => {}
        }
    }
    Ok((text.join("\n\n"), images))
}

fn spec(app: Option<&AppHandle>, request: &PromptRequest, chat: &str, servers: Vec<Value>) -> Result<Spec, String> {
    let (text, images) = split_prompt(request)?;
    let access = access_name(request);
    let mut kept = request.clone();
    // The rules need neither. The prompt can be large, and a joining window shows only the user's words.
    kept.prompt = display_user_text(&request.project, &text);
    kept.attachments = Vec::new();
    if let Some(app) = app {
        fill_skill_roots(app, &mut kept);
    }
    Ok(Spec {
        turn: request.turn_id.clone(), chat: chat.to_owned(), provider: request.agent.clone(), cwd: request.cwd().to_owned(), text, images,
        model: named(&request.model), effort: named(&request.thinking), fast: request.fast == Some(true),
        servers,
        access: access.into(), ask_first: access == "full" && !request.always_ask.is_empty(), unattended: false, temporary: false,
        writable: if access == "edit" { request.additional_projects.iter().filter(|row| !row.read_only()).map(|row| row.path.clone()).collect() } else { Vec::new() },
        timeout_secs: request.timeout_secs.into(), tools: Default::default(),
        rules: json!(Rules { worktree: request.worktree.clone(), memory: Memory::of(app), request: kept }),
        launch: host::custom_launch(&request.agent).unwrap_or_default(),
    })
}

fn servers(app: &AppHandle, request: &PromptRequest) -> Result<Vec<Value>, String> {
    if request.simple_turn() {
        return Ok(Vec::new());
    }
    let args = mcp_args(app, &request.project, &request.agent, &request.session)?;
    let Some(path) = args.get(1) else { return Ok(Vec::new()) };
    let mut servers = read_session_file(Path::new(path))?["mcpServers"].take().as_array().cloned().unwrap_or_default();
    if let Some(allow) = request.tool_allowlist() {
        servers.retain(|server| {
            server.get("name").and_then(Value::as_str).is_some_and(|name| crate::agents::modes::tool_allowed(allow, name))
        });
    }
    Ok(servers)
}

/// The daemon applies the permission policy as the user wrote it.
pub(super) fn prepare(app: &AppHandle, request: &mut PromptRequest) -> Result<Vec<String>, String> {
    let policy = request.policy_json.clone();
    let rules = prepare_prompt(app, request)?;
    request.policy_json = policy;
    Ok(rules)
}

/// Sends a turn. A lost answer can mean that it did arrive, so nothing sends it twice.
fn begin(request: &PromptRequest, spec: &Spec) -> Result<(), String> {
    prompt_stop::check()?;
    emit_log(AgentRuntime::Daemon, &request.turn_id, "sent", format!("{} --model {} --effort {} --access {}{}", request.agent,
        spec.model.as_deref().unwrap_or("default"), spec.effort.as_deref().unwrap_or("default"), spec.access, if spec.temporary { " --temporary" } else { "" }));
    client(true)?.call(json!({"op": "prompt", "spec": spec}), CALL_WAIT).map(drop)
}

pub(super) fn temporary(id: &str) -> bool {
    id.starts_with(TEMPORARY)
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub(super) struct Model {
    pub id: String,
    pub name: String,
    pub fast: bool,
    pub current: bool,
    pub efforts: Vec<String>,
    #[serde(rename = "inputModalities", skip_serializing_if = "Option::is_none")]
    pub input_modalities: Option<Vec<String>>,
}

/// Asks the provider which models the account can use, and keeps the answer for the next start.
pub(super) fn models(agent: &str) -> Result<Vec<Model>, String> {
    let list = client(true)?.call(json!({"op": "models", "provider": agent, "launch": host::custom_launch(agent).unwrap_or_default()}), MODELS_WAIT)?;
    let mut models: Vec<Model> = serde_json::from_value(list).map_err(|error| format!("{agent} sent a model list that ce-wiki cannot read: {error}"))?;
    models.retain(|model| !model.id.trim().is_empty());
    if models.is_empty() {
        return Err(format!("{agent} did not report a model list."));
    }
    for model in models.iter_mut().filter(|model| model.name.trim().is_empty()) {
        model.name = model.id.clone();
    }
    if let Ok(text) = serde_json::to_vec(&models) {
        let _ = crate::fs_edit::atomic_write(&cli_models_cache_path(agent), &text);
    }
    Ok(models)
}

pub(super) struct Remote;

impl AgentBackend for Remote {
    fn runtime(&self) -> AgentRuntime {
        AgentRuntime::Daemon
    }

    fn owns(&self, record_id: Option<&str>) -> bool {
        record_id.is_some_and(|id| Owner::of(id) == Some(Owner::Daemon))
    }

    fn start(&self, _app: &AppHandle, chat: &Chat, _simple: bool) -> Result<AgentSession, String> {
        if let Some(saved) = open_chat(chat.project, chat.agent, chat.session) {
            warm();
            return Ok(saved);
        }
        create_chat(chat.project, chat.agent, chat.session)
    }

    fn send(&self, app: &AppHandle, mut request: PromptRequest) -> Result<TurnResult, String> {
        let saved = open_chat(&request.project, &request.agent, &request.session).ok_or("This chat was closed. Reopen it to continue.")?;
        if request.record_id.as_deref().is_some_and(|id| !id.is_empty() && id != saved.record_id) {
            return Err("This chat changed. Reopen it and try again.".into());
        }
        let rules = prepare(app, &mut request)?;
        if let Some(prior) = chats::prior_context(&saved.record_id) {
            request.prompt = format!("Continue this conversation from the earlier transcript.\n\n{prior}\n\n{}", request.prompt);
        }
        let request = &request;
        let _registered = Registered::new(request);
        begin(request, &spec(Some(app), request, &saved.record_id, servers(app, request)?)?)?;
        emit(app, request, session_update(&json!({"sessionUpdate": "ce_wiki_rules", "rules": rules})));
        progress(app, request, "launched");
        let mut result = follow(app, request)?;
        result.record_id = Some(saved.record_id);
        Ok(result)
    }

    fn cancel(&self, _app: &AppHandle, chat: &Chat, turn: Option<&str>, _cooperative: bool) -> Result<(), String> {
        let turns: Vec<String> = match turn {
            Some(turn) => vec![turn.to_owned()],
            None => running_lock().iter()
                .filter(|(_, run)| run.project == chat.project && run.agent == chat.agent && run.session == chat.session)
                .map(|(id, _)| id.clone()).collect(),
        };
        // `follow` watches for the stop and passes it on.
        for turn in turns {
            prompt_stop::request(&turn, chat.project, chat.agent, chat.session)?;
            if let Some(run) = running_lock().get_mut(&turn) {
                run.cancelled = true;
                run.task_usage = Arc::new(());
            }
            crate::agent_questions::cancel_for_turn(&turn);
        }
        Ok(())
    }
}

