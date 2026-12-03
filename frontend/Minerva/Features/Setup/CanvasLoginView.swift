//
//  CanvasLoginView.swift
//  Minerva
//
//  Signs in to a school's Canvas in a web view, so single sign-on works, then reads the calendar feed link
//  from the signed-in session. Minerva never sees the student's password.
//

import SwiftUI
import WebKit

enum CanvasLoginPhase {
    case signingIn, finding
}

/// What to read from Canvas once the student has signed in.
enum CanvasLoginGoal {
    case calendarLink((URL) -> Void)
    case courses(([CanvasCourse]) -> Void)
}

struct CanvasLoginSheet: View {
    @Environment(\.dismiss) private var dismiss
    let school: CanvasSchool
    let goal: CanvasLoginGoal
    @State private var phase = CanvasLoginPhase.signingIn
    @State private var failure: String?

    private var isImportingCourses: Bool { if case .courses = goal { true } else { false } }

    var body: some View {
        NavigationStack {
            ZStack(alignment: .bottom) {
                CanvasWebView(school: school, goal: goal, phase: $phase, onFinish: { deliver in
                    dismiss()
                    deliver()
                }, onFailure: { failure = $0 })
                .ignoresSafeArea(edges: .bottom)

                if phase == .finding, failure == nil {
                    HStack(spacing: 10) {
                        ProgressView()
                        Text(isImportingCourses ? "Finding your courses…" : "Finding your calendar…").font(.subheadline.weight(.medium))
                    }
                    .padding(.horizontal, 18).padding(.vertical, 12)
                    .background(.regularMaterial, in: Capsule())
                    .padding(.bottom, 24)
                }
                if let failure {
                    ErrorBanner(message: failure)
                        .padding(16)
                        .background(.bar)
                }
            }
            .navigationTitle(school.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            }
        }
    }
}

private struct CanvasWebView: UIViewRepresentable {
    let school: CanvasSchool
    let goal: CanvasLoginGoal
    @Binding var phase: CanvasLoginPhase
    let onFinish: (() -> Void) -> Void
    let onFailure: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        // Nothing is kept afterwards, so the next person to import isn't already signed in as this one.
        configuration.websiteDataStore = .nonPersistent()
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        if let url = URL(string: "https://\(school.host)/login") { web.load(URLRequest(url: url)) }
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        context.coordinator.parent = self
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        var parent: CanvasWebView
        private var openedCalendar = false
        private var finished = false
        private var attempts = 0

        init(_ parent: CanvasWebView) {
            self.parent = parent
        }

        /// Asks the page, using the student's session, who they are and what their calendar feed is. Canvas
        /// puts the feed in the profile (`calendar.ics`). If it isn't there, the calendar page itself is searched.
        private static let script = """
        let loggedIn = false, ics = null;
        try {
          const r = await fetch('/api/v1/users/self/profile', { credentials: 'same-origin', headers: { 'Accept': 'application/json' } });
          if (r.ok) {
            loggedIn = true;
            const text = (await r.text()).replace(/^while\\(1\\);/, '');
            const profile = JSON.parse(text);
            ics = (profile.calendar && profile.calendar.ics) || null;
          }
        } catch (e) {}
        if (loggedIn && !ics) {
          const match = document.documentElement.innerHTML.match(/https?:\\/\\/[^"'\\s<>\\\\]+\\/feeds\\/calendars\\/user_[A-Za-z0-9_]+\\.ics/);
          if (match) ics = match[0];
        }
        return { loggedIn: loggedIn, ics: ics };
        """

        /// Canvas's own course list, a page at a time. The `Link` header says where the next page is.
        private static let coursesScript = """
        let next = '/api/v1/courses?enrollment_state=active&include[]=term&per_page=100';
        const courses = [];
        for (let page = 0; next && page < 10; page++) {
          const r = await fetch(next, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } });
          if (!r.ok) return { loggedIn: r.status !== 401, courses: null };
          const list = JSON.parse((await r.text()).replace(/^while\\(1\\);/, ''));
          for (const c of list) {
            if (c.name) courses.push({ name: c.name, code: c.course_code || '', term: (c.term && c.term.name) || '' });
          }
          const link = (r.headers.get('Link') || '').match(/<([^>]+)>;\\s*rel="next"/);
          next = link ? link[1] : null;
        }
        return { loggedIn: true, courses: courses };
        """

        private func readCourses(_ webView: WKWebView, deliver: @escaping ([CanvasCourse]) -> Void) async {
            // Fails quietly while signed out: the student is still on the sign-in pages.
            guard let result = try? await webView.callAsyncJavaScript(Self.coursesScript, contentWorld: .page) as? [String: Any],
                  !finished, result["loggedIn"] as? Bool == true else { return }
            parent.phase = .finding
            guard let list = result["courses"] as? [[String: String]] else {
                parent.onFailure("Signed in, but Canvas wouldn't share your course list. You can add courses by hand instead.")
                return
            }
            finished = true
            webView.stopLoading()
            let courses = list.compactMap { entry -> CanvasCourse? in
                guard let name = entry["name"]?.trimmed, !name.isEmpty else { return nil }
                let code = entry["code"]?.trimmed ?? ""
                let term = entry["term"]?.trimmed ?? ""
                // Canvas repeats the name as the code, and calls a missing term "Default Term".
                return CanvasCourse(name: name, code: code == name ? "" : code, term: term == "Default Term" ? "" : term)
            }
            parent.onFinish { deliver(courses) }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard !finished, let url = webView.url, url.host?.lowercased() == parent.school.host else { return }
            Task {
                switch parent.goal {
                case .calendarLink(let deliver): await inspect(webView, url: url, deliver: deliver)
                case .courses(let deliver): await readCourses(webView, deliver: deliver)
                }
            }
        }

        private func inspect(_ webView: WKWebView, url: URL, deliver: @escaping (URL) -> Void) async {
            let result = try? await webView.callAsyncJavaScript(Self.script, contentWorld: .page) as? [String: Any]
            guard !finished, result?["loggedIn"] as? Bool == true else { return }

            let onCalendar = url.path.hasPrefix("/calendar")
            if !onCalendar && !openedCalendar {
                // Signed in: go to the calendar, which is where the feed lives.
                openedCalendar = true
                parent.phase = .finding
                if let calendar = URL(string: "https://\(parent.school.host)/calendar") { webView.load(URLRequest(url: calendar)) }
                return
            }
            guard onCalendar else { return }
            parent.phase = .finding

            if let link = (result?["ics"] as? String).flatMap(CanvasFeed.normalize) {
                finished = true
                webView.stopLoading()
                parent.onFinish { deliver(link) }
            } else if attempts < 3 {
                // The calendar page builds itself after it loads, so look again shortly.
                attempts += 1
                try? await Task.sleep(for: .seconds(1.5))
                await inspect(webView, url: url, deliver: deliver)
            } else {
                parent.onFailure("Signed in, but we couldn't find your calendar link. You can paste it in instead.")
            }
        }

        // Sign-in pages sometimes open in a new window. Keep them in this one.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if navigationAction.targetFrame == nil { webView.load(navigationAction.request) }
            return nil
        }
    }
}
