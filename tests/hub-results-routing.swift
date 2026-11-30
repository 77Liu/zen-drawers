import Cocoa
import WebKit

@main
@MainActor
struct HubResultsRoutingTest {
    static func main() async throws {
        let origin = "https://77liu.top"
        let canonical = origin + "/console/api/zen/"
        let legacy = origin + "/personal-hub/zen/"
        let login = origin + "/console/api/login"
        precondition(HubResultsRoute.home.absoluteString == canonical)
        precondition(HubResultsRoute.isEntry(URL(string: legacy)))
        precondition(HubResultsRoute.isEntry(URL(string: canonical)))
        precondition(HubResultsRoute.allowsNavigation(URL(string: canonical + "#qa")))
        precondition(HubResultsRoute.allowsNavigation(URL(string: "https://77liu.top:443/console/api/zen/")))

        let denied = [
            legacy, login, login + "/certificate", origin + "/console/",
            origin + "/console/api/zen-other/", canonical + "assets/example.js",
            "http://77liu.top/console/api/zen/", "https://77liu.top:444/console/api/zen/",
            "https://guest@77liu.top/console/api/zen/", "https://77liu.top.example/console/api/zen/",
            origin + "/console/api/zen%2F"
        ]
        for url in denied {
            precondition(!HubResultsRoute.allowsNavigation(URL(string: url)), url)
        }

        let data = Data(HubResultsRoute.contentRules.utf8)
        let rules = try JSONSerialization.jsonObject(with: data) as! [[String: [String: Any]]]
        func requestAllowed(_ url: String) -> Bool {
            var allowed = true
            for rule in rules {
                let pattern = rule["trigger"]!["url-filter"] as! String
                if url.range(of: pattern, options: .regularExpression) != nil {
                    allowed = rule["action"]!["type"] as! String != "block"
                }
            }
            return allowed
        }
        for url in [canonical, canonical + "cloud-store.js", canonical + "view?rev=-1", login] {
            precondition(requestAllowed(url), url)
        }
        for url in [legacy, login + "/certificate", login + "-other", origin + "/console/",
                    "https://77liu.top:444/console/api/zen/", "https://77liu.top.example/console/api/login"] {
            precondition(!requestAllowed(url), url)
        }

        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = WKContentRuleListStore(url: directory)!
        let list = try await store.compileContentRuleList(
            forIdentifier: "zen-hub-routing-test", encodedContentRuleList: HubResultsRoute.contentRules
        )!
        print("PASS: canonical navigation, old local launch link, precise resource and login rules, WebKit rule compilation")

        if CommandLine.arguments.contains("--live") {
            let configuration = WKWebViewConfiguration()
            configuration.websiteDataStore = .nonPersistent()
            configuration.userContentController.add(list)
            let view = WKWebView(frame: .zero, configuration: configuration)
            view.load(URLRequest(url: HubResultsRoute.home))
            for _ in 0..<120 {
                try await Task.sleep(nanoseconds: 150_000_000)
                guard !view.isLoading, view.url == HubResultsRoute.home else { continue }
                let status = try await view.callAsyncJavaScript(
                    """
                    if (!document.querySelector('form input[type=password]')) return null;
                    const response = await fetch('/console/api/login', {method:'GET'});
                    return response.status;
                    """,
                    arguments: [:], in: nil, contentWorld: .page
                )
                guard let code = status as? Int, (100...599).contains(code) else { continue }
                print("PASS: real canonical login shell in isolated WebKit; login route HTTP \(code) reached by GET")
                return
            }
            preconditionFailure("The canonical login page did not render in isolated WebKit")
        }
    }
}
