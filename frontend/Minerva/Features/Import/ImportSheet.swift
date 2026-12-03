//
//  ImportSheet.swift
//  Minerva
//
//  Saves a PDF or image shared from another app into a chat or a course.
//

import SwiftUI

struct ImportSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(Router.self) private var router
    @Environment(\.dismiss) private var dismiss
    let shared: SharedFile

    private enum Destination: Hashable { case chat, course }

    @State private var file: PickedFile?
    @State private var errorMessage: String?
    @State private var destination = Destination.course
    @State private var courseId: String?
    @State private var docType = DocType.textbook
    /// `nil` while the course's files are being checked, or if they couldn't be.
    @State private var hasSyllabus: Bool?
    @State private var job: UploadJob?
    @State private var showAddCourse = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if let file {
                        Text(file.filename).font(.headline)
                        if let job {
                            UploadRow(job: job)
                            Text("You can close this. The upload carries on.")
                                .font(.footnote).foregroundStyle(Color.subtleText)
                        } else {
                            Picker("Save to", selection: $destination) {
                                Text("A course").tag(Destination.course)
                                Text("A chat").tag(Destination.chat)
                            }
                            .pickerStyle(.segmented)
                            if destination == .course { courseSection(file) } else { chatSection(file) }
                        }
                    } else if errorMessage == nil {
                        ProgressView().frame(maxWidth: .infinity)
                    }
                    if let errorMessage { ErrorBanner(message: errorMessage) }
                }
                .padding(20)
            }
            .navigationTitle("Import file")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(job == nil ? "Cancel" : "Done") { dismiss() } }
            }
            .sheet(isPresented: $showAddCourse) { AddCourseSheet() }
            .task { load() }
            .task(id: courseId) { await checkSyllabus() }
        }
    }

    // MARK: Course

    @ViewBuilder
    private func courseSection(_ file: PickedFile) -> some View {
        if store.pickableCourses.isEmpty {
            Text("You haven't added any courses yet.").foregroundStyle(Color.subtleText)
            Button("Add course") { showAddCourse = true }.buttonStyle(.soft)
        } else {
            LabeledField(label: "Course") {
                CoursePicker(selection: $courseId, allowNone: false)
            }
            // The API only accepts images as images, so there is nothing to choose.
            if file.isImage {
                Text("It will be saved as an image. A syllabus or textbook has to be a PDF.")
                    .font(.footnote).foregroundStyle(Color.subtleText)
            } else {
                LabeledField(label: "Save as") {
                    Picker("Save as", selection: $docType) {
                        Text("Textbook / other").tag(DocType.textbook)
                        Text("Syllabus").tag(DocType.syllabus)
                    }
                    .pickerStyle(.segmented)
                    if docType == .syllabus, hasSyllabus == true {
                        Text("This course already has a syllabus. A course can only have one.")
                            .font(.footnote).foregroundStyle(.red)
                    }
                }
            }
            Button("Save to course") { save(file) }
                .buttonStyle(.primary)
                .disabled(courseId == nil || (!file.isImage && docType == .syllabus && hasSyllabus != false))
        }
    }

    private func checkSyllabus() async {
        hasSyllabus = nil
        guard let courseId else { return }
        // Uploads started here may not be on the server's list yet.
        let uploading = store.jobs(for: courseId).contains { $0.docType == .syllabus && !$0.isFailed }
        do {
            let files = try await store.api.listFiles(courseId: courseId)
            guard !Task.isCancelled else { return }
            hasSyllabus = uploading || files.contains(where: \.countsAsSyllabus)
        } catch {
            guard !Task.isCancelled else { return }
            errorMessage = error.localizedDescription
        }
    }

    private func save(_ file: PickedFile) {
        guard let courseId else { return }
        let job = UploadJob(courseId: courseId, file: file, docType: file.isImage ? .image : docType)
        store.enqueue(job)
        self.job = job
        errorMessage = nil
    }

    // MARK: Chat

    @ViewBuilder
    private func chatSection(_ file: PickedFile) -> some View {
        if store.recentThreads.isEmpty {
            Text("No chats yet. Start one first, or save the file to a course.").foregroundStyle(Color.subtleText)
        } else {
            Text("The file is added to your message. Nothing is sent until you send it.")
                .font(.footnote).foregroundStyle(Color.subtleText)
            RowGroup {
                ForEach(store.recentThreads) { thread in
                    Button { attach(file, to: thread) } label: {
                        HStack(spacing: 12) {
                            Badge(text: store.initials(thread.courseId), size: 40)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(thread.title).font(.headline).lineLimit(1)
                                Text("\(store.courseLabel(thread.courseId)) · \(thread.updatedAt.relativeDay)")
                                    .font(.subheadline).foregroundStyle(Color.subtleText).lineLimit(1)
                            }
                            Spacer(minLength: 8)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func attach(_ file: PickedFile, to thread: ChatThread) {
        router.incomingAttachment = IncomingAttachment(threadId: thread.threadId, file: file)
        router.openChat(thread)
        dismiss()
    }

    // MARK: Loading

    /// Takes a copy of the shared file, and removes the one the system left in the app's inbox.
    private func load() {
        guard file == nil, errorMessage == nil else { return }
        do {
            file = try PickedFile.make(from: shared.url, allowImages: true)
            if shared.url.path.contains("/Documents/Inbox/") { try? FileManager.default.removeItem(at: shared.url) }
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
