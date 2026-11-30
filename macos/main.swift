import Cocoa
import WebKit
import UniformTypeIdentifiers

// The native settings window reuses the exact same editor and preview as the extension.
// Desktop composer automation is intentionally not enabled before live AX validation.
final class SettingsController: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private let preferenceKey = "hold-to-think.v1"

    private func updateInitialSettings(_ data: Data, in controller: WKUserContentController) {
        guard let json = String(data: data, encoding: .utf8) else { return }
        controller.removeAllUserScripts()
        controller.addUserScript(WKUserScript(source: "window.nativeSettings = \(json);",
                                              injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(self, name: "settings")
        configuration.userContentController.add(self, name: "exportSettings")
        if let data = UserDefaults.standard.data(forKey: preferenceKey) {
            updateInitialSettings(data, in: configuration.userContentController)
        }
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.uiDelegate = self
        webView.navigationDelegate = self
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1120, height: 860),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Hold to Think"
        window.minSize = NSSize(width: 420, height: 600)
        window.contentView = webView
        window.center()
        installMenu()
        guard let resources = Bundle.main.resourceURL else { return }
        let page = resources.appendingPathComponent("editor/index.html")
        webView.loadFileURL(page, allowingReadAccessTo: resources.appendingPathComponent("editor"))
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func installMenu() {
        let bar = NSMenu()
        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "退出 Hold to Think", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        bar.addItem(appItem)
        let editItem = NSMenuItem()
        editItem.title = "编辑"
        let editMenu = NSMenu(title: "编辑")
        for (title, action, key) in [("撤销", "undo:", "z"), ("剪切", "cut:", "x"), ("复制", "copy:", "c"), ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")] {
            editMenu.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
        }
        editItem.submenu = editMenu
        bar.addItem(editItem)
        NSApp.mainMenu = bar
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let url = message.frameInfo.request.url, url.isFileURL,
              let data = try? JSONSerialization.data(withJSONObject: message.body, options: [.prettyPrinted, .sortedKeys]) else { return }
        if message.name == "settings" {
            UserDefaults.standard.set(data, forKey: preferenceKey)
            updateInitialSettings(data, in: userContentController)
        } else if message.name == "exportSettings" {
            let panel = NSSavePanel()
            panel.allowedContentTypes = [.json]
            panel.nameFieldStringValue = "hold-to-think.json"
            panel.beginSheetModal(for: window) { response in
                guard response == .OK, let target = panel.url else { return }
                do { try data.write(to: target, options: .atomic) }
                catch { self.showError(error) }
            }
        }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.json]
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.navigationType == .linkActivated,
           let url = navigationAction.request.url,
           ["https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-usage-limits",
            "https://chatgpt.com/codex/settings/usage"].contains(url.absoluteString) {
            decisionHandler(.cancel)
            NSWorkspace.shared.open(url)
            return
        }
        guard let url = navigationAction.request.url,
              let resources = Bundle.main.resourceURL,
              url.isFileURL,
              url.standardizedFileURL.path.hasPrefix(resources.appendingPathComponent("editor").path + "/") else {
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func showError(_ error: Error) {
        let alert = NSAlert(error: error)
        alert.beginSheetModal(for: window)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

let application = NSApplication.shared
let controller = SettingsController()
application.delegate = controller
application.setActivationPolicy(.regular)
application.run()
