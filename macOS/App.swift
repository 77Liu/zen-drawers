import Cocoa
import WebKit
import UniformTypeIdentifiers

func argument(_ name:String) -> String? { guard let index=CommandLine.arguments.firstIndex(of:name),index+1<CommandLine.arguments.count else { return nil }; return CommandLine.arguments[index+1] }
let resourceRoot = Bundle.main.resourceURL!.appendingPathComponent("web")
let serveOnly=CommandLine.arguments.contains("--serve-only")
let dataRoot = serveOnly && argument("--data-dir") != nil ? URL(fileURLWithPath:argument("--data-dir")!) : FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".zen")
let port=UInt16(argument("--port") ?? "19763") ?? 19763

@MainActor
final class ZenApplication: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var window:NSWindow!
    private var web:WKWebView!
    private lazy var hubResults = HubResultsWindow()
    private var server:LocalServer!
    private var store:LocalStore!
    private var downloads=[WKDownload]()
    private var backgroundObservation:NSKeyValueObservation?
    private var checkingTermination=false
    func applicationDidFinishLaunching(_ notification:Notification) {
        if let other=NSRunningApplication.runningApplications(withBundleIdentifier:Bundle.main.bundleIdentifier ?? "local.zen.drawers").first(where:{$0.processIdentifier != ProcessInfo.processInfo.processIdentifier}) { other.activate(options:.activateIgnoringOtherApps); NSApp.terminate(nil); return }
        do {
            store=try LocalStore(root:dataRoot)
            server=LocalServer(store:store,webRoot:resourceRoot,port:port)
            try server.start { [weak self] error in DispatchQueue.main.async { if let error=error { self?.failed(error) } else { self?.showWindow() } } }
        } catch { failed(error) }
    }
    private func showWindow() {
        let config=WKWebViewConfiguration();config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically=true
        web=WKWebView(frame:.zero,configuration:config);web.navigationDelegate=self;web.uiDelegate=self
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:1320,height:900),styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.title="Zen 抽屉";window.minSize=NSSize(width:780,height:580);window.contentView=web;window.delegate=self;window.center();
        // Window geometry lives in .zen as well; no persistent WebKit website store is used.
        window.titlebarAppearsTransparent=true
        window.titlebarSeparatorStyle = .none
        // WebKit derives this color from the page; follow it across theme changes.
        backgroundObservation=web.observe(\.underPageBackgroundColor,options:[.initial,.new]) { [weak self] web,_ in
            DispatchQueue.main.async { [weak self,weak web] in
                guard let web=web else { return };self?.matchWindowBackground(web.underPageBackgroundColor)
            }
        }
        window.setFrameAutosaveName("")
        if let data=try? Data(contentsOf:dataRoot.appendingPathComponent("window.json")),let info=try? JSONSerialization.jsonObject(with:data) as? [String:Double],let w=info["width"],let h=info["height"] { window.setContentSize(NSSize(width:max(780,w),height:max(580,h)));window.center() }
        web.load(URLRequest(url:URL(string:server.origin+"/")!));makeMenu();window.makeKeyAndOrderFront(nil);NSApp.activate(ignoringOtherApps:true)
    }
    private func matchWindowBackground(_ color:NSColor) {
        window.backgroundColor=color
        if let rgb=color.usingColorSpace(.deviceRGB) {
            let brightness=0.2126*rgb.redComponent+0.7152*rgb.greenComponent+0.0722*rgb.blueComponent
            window.appearance=NSAppearance(named:brightness < 0.5 ? .darkAqua : .aqua)
        }
    }
    private func makeMenu() {
        let menu=NSMenu(),appItem=NSMenuItem(),appMenu=NSMenu();appMenu.addItem(withTitle:"关于 Zen 抽屉",action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)),keyEquivalent:"");appMenu.addItem(.separator());appMenu.addItem(withTitle:"退出 Zen 抽屉",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q");appItem.submenu=appMenu;menu.addItem(appItem)
        let fileItem=NSMenuItem(),fileMenu=NSMenu(title:"文件");for (title,action,key) in [("中枢结果",#selector(openHubResults),""),("打开数据文件夹",#selector(openData),""),("在浏览器打开",#selector(openBrowser),""),("重新加载",#selector(reload),"r")] { let item=NSMenuItem(title:title,action:action,keyEquivalent:key);item.target=self;fileMenu.addItem(item) };fileItem.submenu=fileMenu;menu.addItem(fileItem)
        let editItem=NSMenuItem(),edit=NSMenu(title:"编辑");for (title,selector,key) in [("撤销","undo:","z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] { edit.addItem(withTitle:title,action:NSSelectorFromString(selector),keyEquivalent:key) };editItem.submenu=edit;menu.addItem(editItem)
        let windowItem=NSMenuItem(),windows=NSMenu(title:"窗口");windows.addItem(withTitle:"最小化",action:#selector(NSWindow.performMiniaturize(_:)),keyEquivalent:"m");windowItem.submenu=windows;menu.addItem(windowItem);NSApp.windowsMenu=windows;NSApp.mainMenu=menu
    }
    @objc private func openHubResults(){ hubResults.show() }
    @objc private func openData(){NSWorkspace.shared.open(dataRoot)}
    @objc private func openBrowser(){NSWorkspace.shared.open(URL(string:server.origin+"/")!)}
    @objc private func reload(){saveBeforeLeaving { [weak self] saved in if saved { self?.web.reload() } }}
    private func saveBeforeLeaving(_ completion:@escaping(Bool)->Void) {
        guard let web=web else { completion(true); return }
        web.callAsyncJavaScript("return window.ZenRecordEditor ? await window.ZenRecordEditor.prepareToQuit() : true",arguments:[:],in:nil,in:.page) { result in
            switch result {
            case .success(let value): completion((value as? Bool) ?? true)
            case .failure: completion(false)
            }
        }
    }
    func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply {
        if web == nil { return .terminateNow }
        if !checkingTermination {
            checkingTermination=true
            saveBeforeLeaving { [weak self] saved in self?.checkingTermination=false; sender.reply(toApplicationShouldTerminate:saved) }
        }
        return .terminateLater
    }
    func windowShouldClose(_ sender:NSWindow)->Bool { NSApp.terminate(nil); return false }
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void) {
        let alert=NSAlert();alert.messageText=message;alert.addButton(withTitle:"确认");alert.addButton(withTitle:"取消");alert.beginSheetModal(for:window){response in completionHandler(response == .alertFirstButtonReturn)}
    }
    private func failed(_ error:Error){let alert=NSAlert();alert.messageText="Zen 抽屉未能启动";alert.informativeText="\(error.localizedDescription)\n\n如果是地址占用，请退出旧版 Zen 或停止旧版本机服务，再重开。你的数据保留在 ~/.zen。";alert.runModal();NSApp.terminate(nil)}
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool {true}
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows:Bool)->Bool {window?.makeKeyAndOrderFront(nil);return true}
    func applicationWillTerminate(_ notification:Notification){if let frame=window?.contentLayoutRect,let data=try? JSONSerialization.data(withJSONObject:["width":frame.width,"height":frame.height]){try? data.write(to:dataRoot.appendingPathComponent("window.json"),options:.atomic)};try? store?.backup()}
    func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        if navigationAction.request.url == HubResultsWindow.home { openHubResults();decisionHandler(.cancel);return }
        if navigationAction.shouldPerformDownload {decisionHandler(.download);return}
        if let url=navigationAction.request.url,let host=url.host,host != "127.0.0.1",["http","https"].contains(url.scheme ?? "") {NSWorkspace.shared.open(url);decisionHandler(.cancel);return}
        decisionHandler(.allow)
    }
    func webView(_ webView:WKWebView,createWebViewWith configuration:WKWebViewConfiguration,for navigationAction:WKNavigationAction,windowFeatures:WKWindowFeatures)->WKWebView? {if navigationAction.request.url == HubResultsWindow.home { openHubResults();return nil };if let url=navigationAction.request.url,["http","https"].contains(url.scheme ?? ""){NSWorkspace.shared.open(url)};return nil}
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping([URL]?)->Void){let panel=NSOpenPanel();panel.canChooseFiles=true;panel.canChooseDirectories=false;panel.allowsMultipleSelection=parameters.allowsMultipleSelection;panel.beginSheetModal(for:window){result in completionHandler(result == .OK ? panel.urls:nil)}}
    func webView(_ webView:WKWebView,navigationAction:WKNavigationAction,didBecome download:WKDownload){download.delegate=self;downloads.append(download)}
    func webView(_ webView:WKWebView,navigationResponse:WKNavigationResponse,didBecome download:WKDownload){download.delegate=self;downloads.append(download)}
    func download(_ download:WKDownload,decideDestinationUsing response:URLResponse,suggestedFilename:String,completionHandler:@escaping(URL?)->Void){let panel=NSSavePanel();panel.nameFieldStringValue=suggestedFilename;panel.canCreateDirectories=true;panel.showsTagField=false;panel.isExtensionHidden=false;panel.directoryURL=FileManager.default.urls(for:.downloadsDirectory,in:.userDomainMask).first;if let type=UTType(filenameExtension:(suggestedFilename as NSString).pathExtension){panel.allowedContentTypes=[type];panel.allowsOtherFileTypes=true};panel.beginSheetModal(for:window){result in completionHandler(result == .OK ? panel.url:nil)}}
    func downloadDidFinish(_ download:WKDownload){downloads.removeAll{$0 === download}}
    func download(_ download:WKDownload,didFailWithError error:Error,resumeData:Data?){downloads.removeAll{$0 === download}}
}

/// A dedicated, ephemeral WebKit view. It shares no storage or message handlers
/// with the local notebook, and subrequests are restricted to the Hub.
@MainActor
private final class HubResultsWindow: NSObject, WKNavigationDelegate {
    static let home = URL(string: "https://77liu.top/personal-hub/zen/")!
    private let window: NSWindow
    private let view: WKWebView
    private let status = NSTextField(labelWithString: "正在连接个人中枢…")
    private var rulesReady = false

    override init() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        view = WKWebView(frame: .zero, configuration: config)
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1000, height: 720),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        super.init()
        window.title = "中枢结果 · Zen"
        window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 480, height: 360)
        window.center()
        view.navigationDelegate = self
        let reload = NSButton(title: "刷新", target: self, action: #selector(load))
        let browser = NSButton(title: "在浏览器打开", target: self, action: #selector(openInBrowser))
        let row = NSStackView(views: [status, browser, reload])
        row.spacing = 12
        row.edgeInsets = NSEdgeInsets(top: 6, left: 12, bottom: 6, right: 12)
        let container = NSStackView(views: [row, view])
        container.orientation = .vertical
        container.spacing = 0
        window.contentView = container
        row.widthAnchor.constraint(equalTo: container.widthAnchor).isActive = true
        view.widthAnchor.constraint(equalTo: container.widthAnchor).isActive = true
        // Compile before issuing the first request, including embedded resources.
        let rules = #"[{"trigger":{"url-filter":".*"},"action":{"type":"block"}},{"trigger":{"url-filter":"^https://77liu\\.top/personal-hub/"},"action":{"type":"ignore-previous-rules"}}]"#
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "zen-hub-origin-v1", encodedContentRuleList: rules) { [weak self] list, _ in
            guard let self = self else { return }
            guard let list = list else { self.status.stringValue = "中枢连接规则载入失败，请重新启动 Zen。"; return }
            self.view.configuration.userContentController.add(list)
            self.rulesReady = true
            self.load()
        }
    }

    func show() {
        window.makeKeyAndOrderFront(nil)
        if rulesReady && !view.isLoading { load() }
    }

    @objc private func openInBrowser() {
        NSWorkspace.shared.open(Self.home)
    }

    @objc private func load() {
        guard rulesReady else { return }
        status.stringValue = "正在连接个人中枢…"
        view.load(URLRequest(url: Self.home, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = navigationAction.request.url
        let allowed = url?.scheme == "https" && url?.host == Self.home.host &&
            (url?.port == nil || url?.port == 443) && url?.user == nil && url?.password == nil &&
            url?.path.hasPrefix("/personal-hub/") == true
        decisionHandler(allowed ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge,
                 completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let space = challenge.protectionSpace
        guard space.authenticationMethod == NSURLAuthenticationMethodHTTPBasic else {
            completionHandler(.performDefaultHandling, nil)
            return
        }
        guard space.protocol == "https", space.host == Self.home.host, space.port == 443,
              space.realm == "Personal Hub", challenge.previousFailureCount == 0 else {
            completionHandler(.cancelAuthenticationChallenge, nil)
            return
        }
        let passwordFile = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/PersonalAgentHub/credentials/material-web-password")
        guard let password = try? String(contentsOf: passwordFile, encoding: .utf8)
                .trimmingCharacters(in: .whitespacesAndNewlines), !password.isEmpty else {
            status.stringValue = "请在浏览器中使用个人中枢账户登录。"
            completionHandler(.cancelAuthenticationChallenge, nil)
            return
        }
        completionHandler(.useCredential, URLCredential(user: "personal", password: password, persistence: .none))
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if navigationResponse.isForMainFrame,
           let response = navigationResponse.response as? HTTPURLResponse, response.statusCode >= 400 {
            status.stringValue = "个人中枢返回 HTTP \(response.statusCode)，可稍后刷新。"
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        status.stringValue = "个人信息中枢"
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled {
            status.stringValue = "连接失败：\(error.localizedDescription)"
        }
    }
}

@main
struct ZenMain {
static func main() {
if serveOnly {
    do {let store=try LocalStore(root:dataRoot),server=LocalServer(store:store,webRoot:resourceRoot,port:port);try server.start{error in if let error=error {fputs("\(error)\n",stderr);exit(1)}else{print("READY \(server.origin) \(dataRoot.path)");fflush(stdout)}};withExtendedLifetime(server){dispatchMain()}}catch{fputs("\(error)\n",stderr);exit(1)}
} else {
    MainActor.assumeIsolated {let app=NSApplication.shared;app.setActivationPolicy(.regular);let delegate=ZenApplication();app.delegate=delegate;withExtendedLifetime(delegate){app.run()}}
}

}
}
