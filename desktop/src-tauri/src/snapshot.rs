// Debug builds with `--features snapshot` only: pictures of the whole window, drawn by
// the app itself (an app may always draw its own window, so this needs no Screen
// Recording permission). Set FLUOROSTATS_SNAPSHOT_DIR, then write a name into
// `<dir>/request`: the window is saved as `<dir>/<name>.png` and the request removed.
//
// The window's frame view (title bar, traffic lights) is drawn with
// cacheDisplayInRect; the page, which WebKit renders in another process, is taken with
// WKWebView's own snapshot and drawn into the content area; the window buttons are
// drawn again on top, since the page lies under the overlay title bar.

#[cfg(not(debug_assertions))]
compile_error!("the snapshot hook is for debug builds only");

use std::path::PathBuf;
use std::time::Duration;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::MainThreadMarker;
use objc2_app_kit::{
    NSBezierPath, NSBitmapImageFileType, NSBitmapImageRep, NSGraphicsContext, NSImage, NSView,
    NSWindow, NSWindowButton,
};
use objc2_foundation::{NSDictionary, NSError, NSPoint, NSRect, NSSize, NSString};
use objc2_web_kit::WKWebView;
use tauri::{AppHandle, Manager};

const POLL: Duration = Duration::from_millis(200);

/// Watch FLUOROSTATS_SNAPSHOT_DIR for requests (nothing happens without it).
pub fn watch(app: &AppHandle) {
    let Some(dir) = std::env::var_os("FLUOROSTATS_SNAPSHOT_DIR").map(PathBuf::from) else {
        return;
    };
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(POLL);
        let request = dir.join("request");
        let Ok(name) = std::fs::read_to_string(&request) else {
            continue;
        };
        let _ = std::fs::remove_file(&request);
        capture(&app, dir.join(format!("{}.png", name.trim())));
    });
}

fn capture(app: &AppHandle, out: PathBuf) {
    let Some(window) = app.get_webview_window(crate::MAIN_WINDOW) else {
        return;
    };
    let _ = window.with_webview(move |webview| {
        // SAFETY: on macOS these are the window's live NSWindow and WKWebView; with_webview
        // runs on the main thread, where AppKit may be used.
        unsafe {
            let view: Retained<WKWebView> =
                Retained::retain(webview.inner().cast()).expect("a web view");
            let ns_window: Retained<NSWindow> =
                Retained::retain(webview.ns_window().cast()).expect("a window");
            let page_view = view.clone();
            let done = RcBlock::new(move |image: *mut NSImage, _error: *mut NSError| {
                let image = (!image.is_null()).then(|| &*image);
                compose(&ns_window, &page_view, image, &out);
            });
            view.takeSnapshotWithConfiguration_completionHandler(None, &done);
        }
    });
}

/// The window buttons' diameter in points (macOS draws them 12 pt across).
const BUTTON: f64 = 12.0;

/// Draw `chrome` (the frame view's own picture) back over one window button, clipped to
/// the button's circle, so the page's snapshot does not cover it.
unsafe fn draw_button_from(chrome: &NSBitmapImageRep, button: &NSView, frame: &NSView) {
    let place = button.convertRect_toView(button.bounds(), Some(frame));
    let circle = NSRect::new(
        NSPoint::new(
            place.origin.x + (place.size.width - BUTTON) / 2.0,
            place.origin.y + (place.size.height - BUTTON) / 2.0,
        ),
        NSSize::new(BUTTON, BUTTON),
    );
    NSGraphicsContext::saveGraphicsState_class();
    NSBezierPath::bezierPathWithOvalInRect(circle).addClip();
    chrome.drawInRect(frame.bounds());
    NSGraphicsContext::restoreGraphicsState_class();
}

unsafe fn compose(window: &NSWindow, page: &WKWebView, image: Option<&NSImage>, out: &PathBuf) {
    let _main = MainThreadMarker::new().expect("the main thread");
    let Some(frame) = window.contentView().and_then(|content| content.superview()) else {
        return;
    };
    let bounds = frame.bounds();
    let (Some(rep), Some(chrome)) = (
        frame.bitmapImageRepForCachingDisplayInRect(bounds),
        frame.bitmapImageRepForCachingDisplayInRect(bounds),
    ) else {
        return;
    };
    frame.cacheDisplayInRect_toBitmapImageRep(bounds, &rep);
    frame.cacheDisplayInRect_toBitmapImageRep(bounds, &chrome);
    let Some(context) = NSGraphicsContext::graphicsContextWithBitmapImageRep(&rep) else {
        return;
    };
    NSGraphicsContext::saveGraphicsState_class();
    NSGraphicsContext::setCurrentContext(Some(&context));
    if let Some(image) = image {
        image.drawInRect(page.convertRect_toView(page.bounds(), Some(&frame)));
    }
    for kind in [
        NSWindowButton::CloseButton,
        NSWindowButton::MiniaturizeButton,
        NSWindowButton::ZoomButton,
    ] {
        if let Some(button) = window.standardWindowButton(kind) {
            draw_button_from(&chrome, &button, &frame);
        }
    }
    context.flushGraphics();
    NSGraphicsContext::restoreGraphicsState_class();
    if let Some(png) =
        rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
    {
        png.writeToFile_atomically(&NSString::from_str(&out.to_string_lossy()), true);
    }
}
