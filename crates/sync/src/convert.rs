//! DriveFile (API) → CatalogItem (banco). `kind` é o único campo calculado.

use estudos_core::drive::{DriveFile, SHORTCUT_MIME};
use estudos_core::probe::{self, Category};
use estudos_store::CatalogItem;

pub fn kind_of(f: &DriveFile) -> &'static str {
    if f.mime_type == SHORTCUT_MIME {
        return "shortcut";
    }
    match probe::categorize(f) {
        Category::Folder => "folder",
        Category::Video => "video",
        Category::Audio => "audio",
        Category::Pdf => "pdf",
        Category::Image => "image",
        Category::Subtitle => "subtitle",
        Category::Html => "html",
        Category::GoogleNative => "google_native",
        Category::OfficeDoc => "office",
        Category::TextOrCode => "text",
        Category::Archive => "archive",
        Category::Other => "other",
    }
}

pub fn to_item(f: &DriveFile, parent: Option<&str>) -> CatalogItem {
    let vm = f.video_media_metadata.as_ref();
    CatalogItem {
        drive_id: f.id.clone(),
        parent_drive_id: parent.map(str::to_string),
        name: f.name.clone(),
        mime_type: f.mime_type.clone(),
        kind: kind_of(f).to_string(),
        size: f.size.map(|s| s as i64),
        md5: f.md5_checksum.clone(),
        modified_time: f.modified_time.clone(),
        head_revision_id: f.head_revision_id.clone(),
        extension: f.file_extension.clone(),
        duration_ms: vm.and_then(|v| v.duration_millis).map(|d| d as i64),
        width: vm.and_then(|v| v.width).map(i64::from),
        height: vm.and_then(|v| v.height).map(i64::from),
        can_download: f.capabilities.as_ref().and_then(|c| c.can_download),
        shortcut_target_id: f.shortcut_details.as_ref().map(|s| s.target_id.clone()),
    }
}
