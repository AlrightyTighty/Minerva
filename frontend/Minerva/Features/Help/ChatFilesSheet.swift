//
//  ChatFilesSheet.swift
//  Minerva
//

import SwiftUI

/// The files the assistant can use in a chat: every ready file in its course, whether or not its full text
/// is in front of the model right now.
struct ChatFilesSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let courseId: String

    @State private var names: [String]?
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            List {
                if let names {
                    if names.isEmpty {
                        Text("No files yet.").foregroundStyle(Color.subtleText)
                    }
                    // Two files can share a name, so rows are identified by position.
                    ForEach(Array(names.enumerated()), id: \.offset) { _, name in
                        Text(name)
                    }
                } else if let errorMessage {
                    ErrorBanner(message: errorMessage)
                } else {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
            .navigationTitle("Files in this chat")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .task {
                do {
                    names = try await store.api.listFiles(courseId: courseId)
                        .filter { $0.status == .ready }
                        .map(\.originalFilename)
                        .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
                } catch {
                    errorMessage = error.localizedDescription
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
