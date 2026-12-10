// A run that ends while the window is not in front (sent to the background with Keep
// Running, or behind another app): the Dock icon counts the runs that ended unseen and
// bounces once, and macOS shows a notification saying which run ended and how. Clicking
// it (or the Dock icon) brings FluoroStats forward on its Results; looking at the window
// again clears the count. The interface says when a run ends (`run_finished`); while the
// window is in front it says so itself, in the page.

use std::sync::atomic::{AtomicI64, Ordering};

use tauri::{AppHandle, Manager, State, UserAttentionType};

/// How many runs ended while the window was not in front: the Dock icon's badge.
#[derive(Default)]
pub struct Unseen(AtomicI64);

impl Unseen {
    /// One more run ended unseen: the count the badge shows now.
    pub fn add(&self) -> i64 {
        self.0.fetch_add(1, Ordering::SeqCst) + 1
    }

    pub fn clear(&self) {
        self.0.store(0, Ordering::SeqCst);
    }
}

/// A run ended (`id`, its job): tell the person when they are not looking at the window.
#[tauri::command]
pub fn run_finished(
    app: AppHandle,
    unseen: State<'_, Unseen>,
    id: String,
    title: String,
    body: String,
) {
    let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) else {
        return;
    };
    if window.is_focused().unwrap_or(false) {
        return;
    }
    let _ = window.set_badge_count(Some(unseen.add()));
    // one bounce of the Dock icon (a flash of the taskbar button elsewhere), not until clicked
    let _ = window.request_user_attention(Some(UserAttentionType::Informational));
    #[cfg(target_os = "macos")]
    notify(&id, &title, &body);
    #[cfg(not(target_os = "macos"))]
    let _ = (id, title, body);
}

/// The window is in front again: whatever ended has been seen.
pub fn seen(app: &AppHandle) {
    app.state::<Unseen>().clear();
    if let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) {
        let _ = window.set_badge_count(None);
    }
}

/// A notification in macOS's Notification Center, once the person allows them (macOS asks
/// the first time); a later one for the same run replaces it.
#[cfg(target_os = "macos")]
fn notify(id: &str, title: &str, body: &str) {
    use block2::RcBlock;
    use objc2::runtime::Bool;
    use objc2_foundation::{NSError, NSString};
    use objc2_user_notifications::{
        UNAuthorizationOptions, UNMutableNotificationContent, UNNotificationRequest,
        UNUserNotificationCenter,
    };

    let (id, title, body) = (id.to_string(), title.to_string(), body.to_string());
    let post = RcBlock::new(move |granted: Bool, error: *mut NSError| {
        if !granted.as_bool() {
            // refused, or the system could not ask (an unsigned build): the badge and the bounce still say it
            // SAFETY: the error, when there is one, is a live NSError for the handler's duration.
            if let Some(error) = unsafe { error.as_ref() } {
                eprintln!(
                    "{}: no notification: {}",
                    env!("APP_NAME"),
                    error.localizedDescription()
                );
            }
            return;
        }
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(&title));
        content.setBody(&NSString::from_str(&body));
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &NSString::from_str(&id),
            &content,
            None,
        );
        UNUserNotificationCenter::currentNotificationCenter()
            .addNotificationRequest_withCompletionHandler(&request, None);
    });
    UNUserNotificationCenter::currentNotificationCenter()
        .requestAuthorizationWithOptions_completionHandler(UNAuthorizationOptions::Alert, &post);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_badge_counts_runs_ended_unseen_until_the_window_is_seen() {
        let unseen = Unseen::default();
        assert_eq!(unseen.add(), 1);
        assert_eq!(unseen.add(), 2);
        unseen.clear();
        assert_eq!(unseen.add(), 1);
    }
}
