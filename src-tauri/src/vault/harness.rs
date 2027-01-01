use super::{MAX_NOTE_BYTES, is_note, mcp, runs, trash_folder};
use crate::{files, fs_edit};
use serde_json::{Value, json};
use std::{collections::HashMap, path::Path};

pub(super) fn schemas(edit: bool) -> Vec<Value> {
    let mut tools: Vec<_> = mcp::tools().as_array().unwrap().iter().map(|row|
        json!({"type":"function","function":{"name":row["name"],"description":row["description"],"parameters":row["inputSchema"]}})
    ).collect();
    if edit {
        for (name, description, fields) in [
            (
                "create_note",
                "Create a new Markdown note. Supply complete text.",
                &["path", "text"][..],
            ),
            (
                "update_note",
                "Replace a note after reading it in full. Supply complete text.",
                &["path", "text"][..],
            ),
            (
                "rename_note",
                "Move a previously read note to an unused vault path. Requires individual approval.",
                &["path", "destination"][..],
            ),
            (
                "delete_note",
                "Move a previously read note to vault trash. Requires individual approval.",
                &["path"][..],
            ),
        ] {
            let props: serde_json::Map<_, _> = fields
                .iter()
                .map(|&field| (field.to_string(), json!({"type":"string","minLength":1})))
                .collect();
            tools.push(json!({"type":"function","function":{"name":name,"description":description,
                "parameters":{"type":"object","additionalProperties":false,"required":fields,"properties":props}}}));
        }
    }
    tools
}

pub(super) struct Harness {
    pub vault: mcp::Vault,
    pub edit: bool,
    pub seen: HashMap<String, String>,
}

pub(super) struct Proposal {
    pub title: String,
    pub individual: bool,
    pub change: runs::Change,
    destination: Option<String>,
}

// Validate each component, including existing parents of a new file and dangling links.
fn plain_path(root: &Path, path: &str) -> Result<String, String> {
    let name = files::normalize_relative(path)?;
    let mut current = root.to_path_buf();
    for part in name.split('/') {
        if part.is_empty() || part.ends_with(['.', ' ']) || part.chars().any(char::is_control) {
            return Err("Invalid note path.".into());
        }
        current.push(part);
        match current.symlink_metadata() {
            Ok(meta) => {
                #[cfg(windows)]
                if std::os::windows::fs::MetadataExt::file_attributes(&meta) & 0x400 != 0 {
                    return Err("Linked paths are unavailable.".into());
                }
                if meta.is_symlink() {
                    return Err("Linked paths are unavailable.".into());
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    fs_edit::resolve(root, &name)?;
    Ok(name)
}

impl Harness {
    fn writable(&self, path: &str) -> Result<String, String> {
        if !self.edit {
            return Err("Read mode cannot change notes.".into());
        }
        let name = plain_path(&self.vault.root, path)?;
        if !is_note(&name)
            || !(self.vault.visible())(&name)
            || name.split('/').any(|p| p.starts_with('.'))
        {
            return Err("Only visible Markdown notes in this vault can be changed.".into());
        }
        Ok(name)
    }

    pub fn read(&mut self, name: &str, args: &Value) -> Result<Value, String> {
        let mut args = args.clone();
        if name == "read_note" && args["count"].is_null() && args.is_object() {
            args["count"] = json!(800);
        }
        let result = self.vault.call(name, &args)?;
        if name == "read_note" && self.edit {
            let path = result["path"].as_str().ok_or("Missing note path.")?;
            if result["startLine"] == 1 && result["more"] == false && args["heading"].is_null() {
                let bytes = std::fs::read(fs_edit::resolve(&self.vault.root, path)?)
                    .map_err(|e| e.to_string())?;
                let (source, _) = fs_edit::decode(&bytes).ok_or("Not a text note.")?;
                // The reader normalizes line endings and adds a final newline.
                if source
                    .lines()
                    .eq(result["text"].as_str().unwrap_or("").lines())
                {
                    self.seen.insert(path.to_string(), source);
                }
            }
        }
        Ok(result)
    }

    pub fn propose(&self, name: &str, args: &Value) -> Result<Proposal, String> {
        let field = |key: &str| {
            args[key]
                .as_str()
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| format!("Missing {key}."))
        };
        let path = self.writable(field("path")?)?;
        let expected = if name == "create_note" {
            if self.vault.root.join(&path).exists() {
                return Err("Note already exists. Read it first.".into());
            }
            None
        } else {
            Some(
                self.seen
                    .get(&path)
                    .ok_or("Read the complete note first (up to 800 lines and 60000 bytes).")?
                    .clone(),
            )
        };
        let mut destination = None;
        let (title, text) = match name {
            "create_note" | "update_note" => {
                let text = field("text")?;
                if text.len() > MAX_NOTE_BYTES as usize || text.contains('\0') {
                    return Err("Invalid or oversized note.".into());
                }
                let verb = if expected.is_none() {
                    "Create"
                } else {
                    "Update"
                };
                (format!("{verb} {path}"), Some(text.to_string()))
            }
            "rename_note" => {
                let to = self.writable(field("destination")?)?;
                if self.vault.root.join(&to).exists() || to.eq_ignore_ascii_case(&path) {
                    return Err("Choose an unused destination.".into());
                }
                let title = format!("Rename {path} → {to}");
                destination = Some(to);
                (title, None)
            }
            "delete_note" => (format!("Move {path} to trash"), None),
            _ => return Err("Unknown tool.".into()),
        };
        Ok(Proposal {
            title,
            individual: text.is_none(),
            change: runs::Change {
                path,
                expected,
                text,
            },
            destination,
        })
    }

    pub fn commit(
        &mut self,
        store: &Path,
        chat: &str,
        proposal: Proposal,
    ) -> Result<runs::Run, String> {
        self.writable(&proposal.change.path)?;
        if let Some(to) = &proposal.destination {
            self.writable(to)?;
        } else if proposal.individual {
            let trash = trash_folder(&self.vault.root);
            plain_path(&self.vault.root, &trash)?;
            if trash.split('/').any(|part| {
                matches!(
                    part.to_ascii_lowercase().as_str(),
                    ".git" | ".ce-ade" | "node_modules"
                )
            }) {
                return Err("Invalid vault trash location.".into());
            }
        }
        self.seen.remove(&proposal.change.path);
        self.vault.checked.set(None);
        runs::commit(
            store,
            &self.vault.root,
            &uuid::Uuid::new_v4().to_string(),
            &proposal.title,
            vec![proposal.change],
            Some(chat.to_string()),
            proposal.destination,
        )
    }
}
