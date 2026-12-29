//! Portable transcript schema used to validate incoming settings backups.
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transcript {
    version: u8,
    id: String,
    project_id: String,
    agent: String,
    title: String,
    updated_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    created_at: Option<String>,
    archived: bool,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    source_device: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    received_by: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    parent_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    running_on: Vec<String>,
    #[serde(default, skip_deserializing, skip_serializing_if = "Vec::is_empty")]
    replaced_records: Vec<String>,
    #[serde(default, skip_deserializing, skip_serializing_if = "Option::is_none")]
    local_record: Option<String>,
    messages: Vec<Message>,
}

#[derive(Serialize, Deserialize, PartialEq)]
struct Message {
    role: String,
    text: String,
}
