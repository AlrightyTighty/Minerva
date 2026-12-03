//
//  DataUseView.swift
//  Minerva
//
//  What Minerva keeps and who else sees it. This describes what the app and backend actually do,
//  so update it when either changes.
//

import SwiftUI

struct DataUseView: View {
    private struct Topic: Identifiable {
        let title: String
        let points: [String]
        var id: String { title }
    }

    private static let topics = [
        Topic(title: "What we store on our servers", points: [
            "Your name and email. If you use a password, we store only a scrambled (hashed) form of it. If you use Google or Microsoft, we store the ID they give your account.",
            "Your courses, assignments (including ones imported from Canvas), work plans and study preferences.",
            "The files you upload, the text we extract from them and short AI-written summaries.",
            "Your chats with Minerva, both your messages and the replies.",
            "Our servers run on Amazon Web Services (AWS) in the United States. The people who run Minerva can access what's stored there.",
        ]),
        Topic(title: "What's shared with AI", points: [
            "Minerva uses AI models, including Anthropic's Claude, through Amazon Bedrock. No training is performed on your chats: Amazon Bedrock's terms guarantee that what you send, and the replies, aren't used to train models or shared with the model makers.",
            "Minerva doesn't train models on your chats either.",
            "In a chat, the AI can get your messages, recent chat history, attached images, the course's files, the related assignment and your study preferences.",
            "Uploaded PDFs are processed by AWS AI services to read, summarize and search them.",
            "Making a work plan sends the assignments' titles, descriptions and due dates, your time zone and your preferences.",
            "Matching a Canvas calendar sends its course names and your course names.",
            "Avoid uploading or typing anything you wouldn't want processed this way.",
        ]),
        Topic(title: "Canvas, Google and Microsoft", points: [
            "You sign in to Canvas on your school's own page. Minerva doesn't read or store your Canvas password, and doesn't keep you signed in.",
            "While signed in, Minerva reads your calendar link or your course list, depending on what you're importing.",
            "Searching for your school sends what you type to Instructure, the company behind Canvas.",
            "Signing in with Google or Microsoft gives us your name, email and account ID. Their own privacy policies also apply.",
        ]),
        Topic(title: "What stays on this device", points: [
            "Your sign-in tokens (in the iOS Keychain), course codes and terms, and calendar items that aren't linked to a course.",
        ]),
        Topic(title: "Removing your data", points: [
            "Removing a file or assignment hides it and stops Minerva using it, but a copy stays on our servers.",
            "Earlier chat replies that quoted a removed file stay in your chat history.",
            "There's currently no way in the app to permanently delete your files, chats or account.",
            "If two people upload an identical file, we reuse the text extracted from it instead of processing it twice.",
        ]),
    ]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                Text("What data do you use?").font(.system(size: 28, weight: .bold))
                Text("Minerva has no ads and we don't sell your data.")
                    .foregroundStyle(Color.subtleText)
                ForEach(Self.topics) { topic in
                    VStack(alignment: .leading, spacing: 10) {
                        Text(topic.title).font(.title3.weight(.semibold))
                        ForEach(topic.points, id: \.self) { point in
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                Text("•").accessibilityHidden(true)
                                Text(point)
                            }
                            .font(.subheadline)
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(20)
        }
        .navigationTitle("Your data")
        .navigationBarTitleDisplayMode(.inline)
    }
}
