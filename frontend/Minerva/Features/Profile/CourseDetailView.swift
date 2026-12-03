//
//  CourseDetailView.swift
//  Minerva
//
//  A course's files: its one syllabus, and everything else.
//

import SwiftUI
import UniformTypeIdentifiers

struct CourseDetailView: View {
    @Environment(AppStore.self) private var store
    @Environment(Router.self) private var router
    let courseId: String
    /// Takes this screen off the navigation stack.
    let close: () -> Void

    private enum Slot { case syllabus, materials }

    /// `nil` until the list has loaded.
    @State private var files: [CourseFile]?
    @State private var picking = Slot.syllabus
    @State private var showImporter = false
    @State private var toRemove: CourseFile?
    @State private var confirmDelete = false
    @State private var isDeleting = false
    @State private var errorMessage: String?

    /// Uploads from this session that aren't done. Once ready, a file is shown from the server's list.
    private var jobs: [UploadJob] { store.jobs(for: courseId).filter { !$0.isReady } }

    private var listed: [CourseFile] {
        let uploading = Set(jobs.compactMap(\.fileId))
        return (files ?? []).filter { !uploading.contains($0.fileId) }
    }

    private var hasSyllabus: Bool {
        listed.contains(where: \.countsAsSyllabus) || jobs.contains { $0.docType == .syllabus && !$0.isFailed }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(store.displayName(courseId)).font(.system(size: 28, weight: .bold))
                    Text([store.code(courseId), store.term(courseId)].compactMap { $0 }.joined(separator: " · "))
                        .foregroundStyle(Color.subtleText)
                }
                if let errorMessage { ErrorBanner(message: errorMessage) }
                if files == nil {
                    if errorMessage == nil {
                        ProgressView().frame(maxWidth: .infinity)
                    } else {
                        Button("Try again") { Task { await load() } }.buttonStyle(.soft)
                    }
                } else {
                    section("Syllabus", slot: .syllabus)
                    section("Textbooks and materials", slot: .materials)
                }
                Button(role: .destructive) {
                    confirmDelete = true
                } label: {
                    if isDeleting { ProgressView() } else { Text("Delete course").foregroundStyle(.red) }
                }
                .buttonStyle(.secondary)
                .disabled(isDeleting)
            }
            .padding(20)
        }
        .navigationTitle("Course")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        // Also covers the course disappearing some other way, such as a refresh after it was deleted elsewhere.
        .onChange(of: store.course(courseId) == nil, initial: true) { _, gone in
            if gone { close() }
        }
        // Reloads when an upload starts, finishes or is removed.
        .task(id: store.jobs(for: courseId).map { "\($0.id) \($0.isFinished)" }) { await load() }
        .fileImporter(
            isPresented: $showImporter,
            allowedContentTypes: picking == .syllabus ? PickedFile.pdfOnly : PickedFile.allowedTypes,
            allowsMultipleSelection: picking == .materials
        ) { result in
            add(result)
        }
        .alert("Delete \(store.displayName(courseId))?", isPresented: $confirmDelete) {
            Button("Delete", role: .destructive) { deleteCourse() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Its files, assignments and chats will be removed from Minerva. This can't be undone.")
        }
        .confirmationDialog(
            "Remove \(toRemove?.originalFilename ?? "this file")?",
            isPresented: Binding(get: { toRemove != nil }, set: { if !$0 { toRemove = nil } }),
            titleVisibility: .visible,
            presenting: toRemove
        ) { file in
            Button("Remove", role: .destructive) { remove(file) }
        } message: { _ in
            Text("Minerva will stop using it in chats.")
        }
    }

    private func section(_ title: String, slot: Slot) -> some View {
        let isSyllabus = slot == .syllabus
        let shownFiles = listed.filter { ($0.docType == .syllabus) == isSyllabus }
        let shownJobs = jobs.filter { ($0.docType == .syllabus) == isSyllabus }
        return VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.title3.weight(.semibold))
            if !shownFiles.isEmpty || !shownJobs.isEmpty {
                RowGroup {
                    ForEach(shownFiles) { file in row(file) }
                    ForEach(shownJobs) { job in UploadRow(job: job) }
                }
            }
            if !isSyllabus || !hasSyllabus {
                Button(isSyllabus ? "Add syllabus" : "Add files") {
                    picking = slot
                    showImporter = true
                }
                .buttonStyle(.soft)
            }
        }
    }

    private func row(_ file: CourseFile) -> some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(file.originalFilename).font(.subheadline.weight(.medium)).lineLimit(1)
                if file.status == .failed {
                    Text(file.error ?? "Processing failed.").font(.footnote).foregroundStyle(.red).lineLimit(2)
                } else if file.status != .ready {
                    Text("Not ready yet. Pull down to refresh.").font(.footnote).foregroundStyle(Color.subtleText)
                }
            }
            Spacer(minLength: 8)
            Button("Remove", role: .destructive) { toRemove = file }
                .font(.subheadline.weight(.medium))
        }
    }

    private func load() async {
        // Deleting also clears the course's uploads, which would otherwise trigger a reload that fails.
        guard !isDeleting, store.course(courseId) != nil else { return }
        do {
            let loaded = try await store.api.listFiles(courseId: courseId)
            files = loaded.sorted { $0.createdAt < $1.createdAt }
            errorMessage = nil
        } catch is CancellationError {
        } catch let error as URLError where error.code == .cancelled {
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func add(_ result: Result<[URL], Error>) {
        errorMessage = nil
        do {
            let picked = try result.get().map { try PickedFile.make(from: $0, allowImages: picking == .materials) }
            for file in picking == .syllabus ? Array(picked.prefix(1)) : picked {
                // The API only accepts images as images.
                let docType: DocType = picking == .syllabus ? .syllabus : file.isImage ? .image : .textbook
                store.enqueue(UploadJob(courseId: courseId, file: file, docType: docType))
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func deleteCourse() {
        isDeleting = true
        errorMessage = nil
        Task {
            do {
                try await store.deleteCourse(courseId)
                // A chat of this course may be open underneath.
                router.chatPath = []
                close()
            } catch {
                errorMessage = error.localizedDescription
                isDeleting = false
            }
        }
    }

    private func remove(_ file: CourseFile) {
        errorMessage = nil
        Task {
            do {
                try await store.deleteFile(courseId: courseId, fileId: file.fileId)
                files?.removeAll { $0.fileId == file.fileId }
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }
}
