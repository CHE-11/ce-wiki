//! Read-only projection of the previous daemon, ACP and native chat stores.
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};
use std::fs;
use std::path::Path;
// Reuse one read-only connection for a whole indexing batch. A native record
// is append-only, so its latest committed sequence and turn identify the snapshot.
pub(crate) struct SearchSource(Option<Connection>);

impl SearchSource {
    pub(crate) fn open(path: Option<&Path>) -> Option<Self> {
        let Some(path) = path else {
            return Some(Self(None));
        };
        if !path.try_exists().ok()? {
            return Some(Self(None));
        }
        let db =
            Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
        db.busy_timeout(std::time::Duration::from_millis(100))
            .ok()?;
        Some(Self(Some(db)))
    }

    pub(crate) fn revision(
        &self,
        project: &str,
        name: &str,
        record: &str,
        base: String,
    ) -> Option<String> {
        let Some(db) = &self.0 else { return Some(base) };
        let row=db.prepare_cached("SELECT h.owner,t.seq,t.turn FROM codex_threads h
            LEFT JOIN codex_text t ON t.record=h.record WHERE h.record=? ORDER BY t.seq DESC LIMIT 1").ok()?
            .query_row([record],|r|Ok((r.get::<_,String>(0)?,r.get::<_,Option<i64>>(1)?,r.get::<_,Option<String>>(2)?))).optional().ok()?;
        let Some((owner, seq, turn)) = row else {
            return Some(base);
        };
        let owner: serde_json::Value = serde_json::from_str(&owner).ok()?;
        if owner[0] != project || owner[1] != "codex" || owner[2] != name {
            return None;
        }
        Some(format!("native:{}", serde_json::json!([base, seq, turn])))
    }

    pub(crate) fn messages(&self, record: &str) -> Option<Vec<serde_json::Value>> {
        let db = self.0.as_ref()?;
        let mixed = db.table_exists(None, "codex_parts").ok()?;
        // Extract just text from mixed turns. Command lines, output and
        // reasoning must never enter the search projection or its previews.
        let mut stmt = db
            .prepare_cached(if mixed {
                "SELECT t.question,t.answer,
             (SELECT json_group_array(json_extract(j.value,'$.text')) FROM json_each(p.parts) j
              WHERE json_extract(j.value,'$.kind')='message' AND json_type(j.value,'$.text')='text')
             FROM codex_text t LEFT JOIN codex_parts p USING(turn) WHERE t.record=? ORDER BY t.seq"
            } else {
                "SELECT question,answer,'[]' FROM codex_text WHERE record=? ORDER BY seq"
            })
            .ok()?;
        let mut rows = stmt.query([record]).ok()?;
        let mut entries = Vec::new();
        let mut bytes = 0usize;
        while let Some(row) = rows.next().ok()? {
            let parts: Vec<String> = serde_json::from_str(&row.get::<_, String>(2).ok()?).ok()?;
            for (kind, text) in [
                ("user", row.get::<_, String>(0).ok()?),
                ("message", row.get::<_, String>(1).ok()?),
            ]
            .into_iter()
            .chain(parts.into_iter().map(|s| ("message", s)))
            {
                if text.is_empty() {
                    continue;
                }
                bytes = bytes.checked_add(text.len())?;
                if bytes > 32 * 1024 * 1024 || entries.len() >= 100_000 {
                    return None;
                }
                entries.push(serde_json::json!({"kind":kind,"text":text}));
            }
        }
        Some(entries)
    }
}
fn is_user_message(message: &Value) -> bool {
    message
        .as_object()
        .is_some_and(|object| object.contains_key("User") || object.contains_key("user"))
}
// Some provider records retain only the start of a long prompt. Keep just
// the missing request next to that record, keyed by the exact saved turn.
fn request_key(index: usize, message: &Value) -> String {
    use sha2::{Digest, Sha256};
    format!(
        "{index}:{:x}",
        Sha256::digest(message.to_string().as_bytes())
    )
}

fn saved_requests(path: &Path) -> std::collections::BTreeMap<String, String> {
    fs::read(path.with_extension("ce-wiki-requests"))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn restore_requests(path: &Path, messages: &mut [Value]) {
    let requests = saved_requests(path);
    if requests.is_empty() {
        return;
    }
    for (index, message) in messages.iter_mut().enumerate() {
        if !is_user_message(message) {
            continue;
        }
        if let Some(body) = requests.get(&request_key(index, message)) {
            let key = if message.get("User").is_some() {
                "User"
            } else {
                "user"
            };
            message[key]["content"] = json!([{ "Text": body }]);
        }
    }
}
fn append_saved_message(entries: &mut Vec<Value>, message: &Value, _project: &str, index: usize) {
    let Some(object) = message.as_object() else {
        return;
    };
    if let Some(user) = object.get("User").or_else(|| object.get("user")) {
        let shown = display(&joined_text(user.get("content")));
        if shown.is_empty() {
            return;
        }
        let id = user
            .get("id")
            .and_then(Value::as_str)
            .filter(|id| !id.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| format!("history-user-{index}"));
        entries.push(json!({ "kind": "user", "id": id, "text": shown }));
        return;
    }
    let Some(agent) = object.get("Agent").or_else(|| object.get("agent")) else {
        return;
    };
    let Some(content) = agent.get("content").and_then(Value::as_array) else {
        return;
    };
    let results = agent.get("tool_results");
    for (part_index, part) in content.iter().enumerate() {
        append_saved_part(entries, part, results, index, part_index);
    }
}

fn append_saved_part(
    entries: &mut Vec<Value>,
    part: &Value,
    results: Option<&Value>,
    index: usize,
    part_index: usize,
) {
    let Some(object) = part.as_object() else {
        return;
    };
    if let Some(value) = object.get("Text").or_else(|| object.get("text")) {
        let text = part_text(value);
        if text.trim().is_empty() {
            return;
        }
        entries.push(json!({
            "kind": "message",
            "id": format!("history-{index}-{part_index}"),
            "text": text,
        }));
        return;
    }
    if let Some(value) = object.get("Thinking").or_else(|| object.get("thinking")) {
        let text = part_text(value).trim().to_string();
        if text.is_empty() {
            return;
        }
        entries.push(json!({
            "kind": "thought",
            "id": format!("history-{index}-{part_index}"),
            "text": text,
        }));
        return;
    }
    let Some(tool) = object.get("ToolUse").or_else(|| object.get("tool_use")) else {
        return;
    };
    let id = tool
        .get("id")
        .and_then(Value::as_str)
        .filter(|id| !id.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("history-tool-{index}-{part_index}"));
    let title = tool
        .get("name")
        .and_then(Value::as_str)
        .filter(|name| !name.is_empty())
        .unwrap_or("Tool call");
    let result = results.and_then(|r| r.get(&id));
    let failed = result
        .and_then(|result| result.get("is_error").or_else(|| result.get("isError")))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    entries.push(json!({"kind":"tool","title":title,"id":id,"status":if failed {"failed"} else {"completed"}}));
}

fn display(text: &str) -> String {
    let text = text.replace("\r\n", "\n");
    let text = crate::agent_ignore::unwrap_prompt(unwrap_security_scope(&text));
    strip_user_instructions(crate::agent_rules::unwrap_prompt(text).0)
}

fn joined_text(content: Option<&Value>) -> String {
    let Some(parts) = content.and_then(Value::as_array) else {
        return String::new();
    };
    let mut text = String::new();
    for part in parts {
        let Some(object) = part.as_object() else {
            continue;
        };
        let Some(value) = object.get("Text").or_else(|| object.get("text")) else {
            continue;
        };
        let piece = part_text(value);
        if piece.is_empty() {
            continue;
        }
        if !text.is_empty() {
            text.push('\n');
        }
        text.push_str(&piece);
    }
    text
}

fn part_text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Object(map) => map
            .get("text")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        _ => String::new(),
    }
}

const SECURITY_LEAD: &str = "<!-- ce-wiki-security -->\n";
const SECURITY_END: &str = "\n<!-- end of ce-wiki-security -->\n\n";

fn unwrap_security_scope(text: &str) -> &str {
    let Some(rest) = text.strip_prefix(SECURITY_LEAD) else {
        return text;
    };
    match rest.find(SECURITY_END) {
        Some(index) => &rest[index + SECURITY_END.len()..],
        None => text,
    }
}
const CONTINUE_LEAD: &str = "<!-- ce-wiki-continue -->\n";
const CONTINUE_END: &str = "\n<!-- end of ce-wiki-continue -->";

fn is_continue_prompt(text: &str) -> bool {
    let trimmed = text.trim();
    trimmed.starts_with(CONTINUE_LEAD.trim_end()) && trimmed.ends_with(CONTINUE_END.trim_start())
}

fn strip_user_instructions(text: &str) -> String {
    let text = crate::project_ade::unwrap_task_guidance(text.trim_start());
    if is_continue_prompt(text) {
        return String::new();
    }
    let text = text.trim_start();
    // A plugin or memory provider may precede the catalog. The generated
    // mode block still delimits the end of the standing instructions.
    if let Some((prefix, mode)) = text.split_once("\n\n<!-- ce-wiki-mode -->\n") {
        if prefix.ends_with(SKILL_GROUP_END) {
            if let Some((_, body)) = mode.split_once("\n<!-- /ce-wiki-mode -->\n\n") {
                return body.trim().to_string();
            }
        }
    }
    strip_standing(text).trim().to_string()
}

/// Leads from `skillsPrompt` and the work-mode directives in `agent-work-modes.ts`.
/// The first two are from messages written before skills were folders.
const SKILL_LEADS: &[&str] = &[
    "Skills and information from the user. Use them when they apply.\n\n",
    "The user invoked these skills for this message. Follow them.\n\n",
    "Skills from the user. Each one is a folder with a SKILL.md. When a skill's description fits the task, read its SKILL.md first, then read other files in that folder only as needed.\n\n",
    "The user invoked these skills for this message. Follow them. Read other files in a skill's folder when its instructions point to them.\n\n",
];
/// Closes a skill group in `skillsPrompt`, so skill text with blank lines is stripped whole.
const SKILL_GROUP_END: &str = "<!-- end of skills -->";
const DIRECTIVES: &[&str] = &[
    "Split this into independent workstreams with clear file ownership. If native subagent tools are available, delegate independent work within the current permissions, track each agent, wait for its result, and integrate and verify the combined changes before finishing. Otherwise do the workstreams sequentially in this session. Do not launch agent CLI processes as a fallback. Keep following running tasks until their exit result or background readiness; an empty log is not completion.",
    "Do not edit files or run commands that change anything. Research the codebase, ask any questions you need, then reply with a concrete implementation plan: the files to change, the steps, and the risks. Stop after the plan.",
    "Answer from the codebase. Read and search only. Do not edit files, do not run commands that change anything, and do not write a patch unless asked.",
    "Debug this. State a few hypotheses, add the smallest logging or checks that can distinguish them, and say what to reproduce. After there is runtime evidence, make a targeted fix and remove the temporary instrumentation. Do not guess a fix first.",
    "Split this into independent workstreams. Do them one at a time in this session, in an order that avoids conflicts. For each workstream, say what it owns, do that work, then move on. Do not start a second agent process.",
];

fn strip_standing(text: &str) -> &str {
    let mut rest = text;
    loop {
        let next = strip_one_skill_group(rest).or_else(|| strip_one_directive(rest));
        let Some(next) = next else {
            break;
        };
        if next == rest {
            break;
        }
        rest = next;
    }
    if rest.trim().is_empty() { text } else { rest }
}

fn strip_one_skill_group(text: &str) -> Option<&str> {
    // The catalog wording has changed over time. Its closing marker is stable.
    if text.starts_with("Skills from the user.")
        || text.starts_with("The user invoked these skills for this message.")
    {
        if let Some((catalog, body)) = text.split_once(SKILL_GROUP_END) {
            if catalog.contains("\n### ") {
                return Some(body.trim_start_matches(['\r', '\n']));
            }
        }
    }
    let lead = SKILL_LEADS.iter().find(|lead| text.starts_with(**lead))?;
    let mut cursor = &text[lead.len()..];
    if !cursor.starts_with("### ") {
        return None;
    }
    if let Some(index) = cursor.find(SKILL_GROUP_END) {
        let rest = &cursor[index + SKILL_GROUP_END.len()..];
        return Some(rest.trim_start_matches(['\r', '\n']));
    }
    loop {
        if !cursor.starts_with("### ") {
            return Some(cursor);
        }
        let index = cursor.find("\n\n")?;
        let next = &cursor[index + 2..];
        if next.starts_with("### ") {
            cursor = next;
            continue;
        }
        return Some(next);
    }
}

fn strip_one_directive(text: &str) -> Option<&str> {
    if let Some(mode) = text.strip_prefix("<!-- ce-wiki-mode -->\n") {
        let (_, body) = mode.split_once("\n<!-- /ce-wiki-mode -->\n\n")?;
        return Some(body);
    }
    // Older turns wrapped plans only and sent the other directives as plain text.
    if let Some(plan) = text.strip_prefix("<!-- ce-wiki-plan -->\n") {
        let (_, body) = plan.split_once("\n<!-- /ce-wiki-plan -->\n\n")?;
        return Some(body);
    }
    // Earlier builds sent the live checklist without a directive wrapper.
    if text.starts_with("Preserve user edits and prior progress.") {
        let (_, body) = text.split_once("\n\nEnd of current plan.\n\n")?;
        return Some(body);
    }
    let directive = DIRECTIVES
        .iter()
        .find(|directive| text.starts_with(**directive))?;
    let rest = &text[directive.len()..];
    Some(rest.strip_prefix("\n\n").unwrap_or(rest))
}

#[derive(Default, serde::Deserialize)]
#[serde(default)]
struct Header {
    #[serde(alias = "sessionName")]
    name: String,
    #[serde(alias = "absoluteCwd", alias = "absolute_cwd")]
    cwd: String,
    title: Option<String>,
    closed: bool,
}

fn folders() -> Vec<std::path::PathBuf> {
    let mut dirs = vec![crate::app_settings::state_folder().join("chats")];
    if let Some(home) = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }) {
        dirs.push(std::path::PathBuf::from(home).join(".acpx/sessions"));
    }
    dirs
}

fn header(path: &Path, root: &str) -> Option<Header> {
    if path.extension()? != "json" || path.is_symlink() {
        return None;
    }
    let h: Header = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
    let id = path.file_stem()?.to_str()?;
    if h.closed
        || !super::is_session(&h.name)
        || h.cwd.is_empty()
        || !crate::project_identity::session_owner(id, &h.cwd, root)
    {
        return None;
    }
    Some(h)
}

pub(super) fn list(root: &str) -> Vec<Value> {
    let mut result = vec![];
    for (i, dir) in folders().iter().enumerate() {
        for file in fs::read_dir(dir).into_iter().flatten().flatten() {
            let path = file.path();
            let Some(h) = header(&path, root) else {
                continue;
            };
            let Some(id) = path.file_stem().and_then(|v| v.to_str()) else {
                continue;
            };
            let title = h.title.unwrap_or_default();
            let title = ["ce-wiki-title", "ce-wiki-summary", "ce-ade-summary"]
                .iter()
                .find_map(|ext| {
                    fs::read_to_string(path.with_extension(ext))
                        .ok()
                        .filter(|s| !s.trim().is_empty())
                })
                .unwrap_or_else(|| {
                    if title.is_empty() || title.starts_with("<!--") {
                        h.name
                    } else {
                        title
                    }
                });
            result.push(json!({"name":format!("legacy-{i}-{id}"),"title":title,"updated":file.metadata().map(|m|super::mtime(&m)).unwrap_or_default()}));
        }
    }
    result
}

pub(super) fn load(root: &str, session: &str, native: Option<&Path>) -> Result<Vec<Value>, String> {
    let (i, id) = session
        .strip_prefix("legacy-")
        .and_then(|s| s.split_once('-'))
        .ok_or("Invalid history.")?;
    let dir = folders()
        .get(i.parse::<usize>().map_err(|_| "Invalid history.")?)
        .cloned()
        .ok_or("Invalid store.")?;
    let path = dir.join(format!("{id}.json"));
    let h = header(&path, root).ok_or("This chat is no longer available in this vault.")?;
    if let Some(source) = SearchSource::open(native)
        && source
            .revision(root, &h.name, id, String::new())
            .is_some_and(|r| r.starts_with("native:"))
        && let Some(mut entries) = source.messages(id).filter(|rows| !rows.is_empty())
    {
        for (i, item) in entries.iter_mut().enumerate() {
            item["id"] = json!(format!("native-{i}"));
            if item["kind"] == "user" {
                item["text"] = json!(display(item["text"].as_str().unwrap_or("")));
            }
        }
        return Ok(entries);
    }
    let mut record: Value =
        serde_json::from_slice(&fs::read(path.as_path()).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
    let messages = record["messages"]
        .as_array_mut()
        .ok_or("No messages in this record.")?;
    restore_requests(&path, messages);
    let mut entries = vec![];
    for (i, message) in messages.iter().enumerate() {
        append_saved_message(&mut entries, message, root, i);
    }
    Ok(entries)
}

#[test]
fn old_chat_projects_only_matching_vault_messages() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("chat-1.json");
    let root = dir.path().to_str().unwrap();
    let record = json!({"name":"knowledge-vault","title":null,"cwd":root,"messages":[
        {"User":{"content":[{"Text":"<!-- ce-wiki-mode -->\nprivate context\n<!-- /ce-wiki-mode -->\n\nHello"}]}},
        {"Agent":{"content":[{"Text":"Good day"}]}}
    ]});
    fs::write(&file, record.to_string()).unwrap();
    assert!(header(&file, root).is_some());
    assert!(header(&file, "unrelated").is_none());
    let mut items = vec![];
    for (i, m) in record["messages"].as_array().unwrap().iter().enumerate() {
        append_saved_message(&mut items, m, root, i);
    }
    assert_eq!(items[0]["text"], "Hello");
    assert_eq!(items[1]["text"], "Good day");
}
