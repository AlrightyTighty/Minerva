//
//  CanvasCoursesSheet.swift
//  Minerva
//
//  Find your school, sign in to Canvas, then choose which of your courses to add.
//

import SwiftUI

struct CanvasCoursesSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var query = ""
    @State private var schools: [CanvasSchool] = []
    @State private var school: CanvasSchool?
    /// `nil` until Canvas has been read.
    @State private var found: [CanvasCourse]?
    @State private var selected: Set<CanvasCourse.ID> = []
    @State private var isSaving = false
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let found { courseList(found) } else { schoolSearch }
                    if let errorMessage { ErrorBanner(message: errorMessage) }
                }
                .padding(20)
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle("Import courses")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(isSaving) }
            }
            .task(id: query) { await search() }
            .fullScreenCover(item: $school) { school in
                CanvasLoginSheet(school: school, goal: .courses { courses in show(courses) })
            }
        }
        .interactiveDismissDisabled(isSaving)
    }

    // MARK: School

    @ViewBuilder
    private var schoolSearch: some View {
        Text("Find your school, then sign in to Canvas.").foregroundStyle(Color.subtleText)
        TextField("Search for your school", text: $query)
            .textFieldStyle(.minerva)
            .autocorrectionDisabled()
        if !schools.isEmpty {
            RowGroup {
                ForEach(schools) { result in
                    Button { school = result } label: {
                        HStack(spacing: 12) {
                            Badge(text: result.initials)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(result.name).font(.headline).multilineTextAlignment(.leading)
                                Text(result.host).font(.subheadline).foregroundStyle(Color.subtleText)
                            }
                            Spacer()
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func search() async {
        let term = query.trimmed
        guard term.count >= 2 else {
            schools = []
            return
        }
        try? await Task.sleep(for: .milliseconds(350))
        guard !Task.isCancelled else { return }
        do {
            let results = try await CanvasDirectory.search(term)
            guard !Task.isCancelled else { return }
            schools = results
            errorMessage = nil
        } catch {
            guard !Task.isCancelled else { return }
            errorMessage = error.localizedDescription
        }
    }

    // MARK: Courses

    @ViewBuilder
    private func courseList(_ courses: [CanvasCourse]) -> some View {
        if courses.isEmpty {
            Text("There are no new courses to add. Any you're enrolled in on Canvas are already in Minerva.")
                .foregroundStyle(Color.subtleText)
        } else {
            Text("Choose the courses to add. You can add their files later.").foregroundStyle(Color.subtleText)
            RowGroup {
                ForEach(courses) { course in
                    Button {
                        if selected.remove(course.id) == nil { selected.insert(course.id) }
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: selected.contains(course.id) ? "checkmark.circle.fill" : "circle")
                                .font(.title3)
                                .foregroundStyle(Color.brand)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(course.name).font(.headline).multilineTextAlignment(.leading)
                                Text([course.code, course.term].filter { !$0.isEmpty }.joined(separator: " · "))
                                    .font(.subheadline).foregroundStyle(Color.subtleText)
                            }
                            Spacer()
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .disabled(isSaving)
            Button {
                add()
            } label: {
                if isSaving { ProgressView().tint(Color.onBrand) } else { Text("Add \(selected.count) \(selected.count == 1 ? "course" : "courses")") }
            }
            .buttonStyle(.primary)
            .disabled(selected.isEmpty || isSaving)
        }
    }

    /// Leaves out courses Minerva already has, and starts with the rest selected.
    private func show(_ courses: [CanvasCourse]) {
        let existing = Set(store.courses.flatMap { course in
            [course.name, store.displayName(course.courseId), store.code(course.courseId)].compactMap { $0?.lowercased() }
        })
        let new = courses.filter { course in
            let names = [course.name, course.code, "\(course.code) \(course.name)"]
            return !names.contains { !$0.isEmpty && existing.contains($0.lowercased()) }
        }
        found = new
        selected = Set(new.map(\.id))
        errorMessage = nil
    }

    private func add() {
        isSaving = true
        errorMessage = nil
        Task {
            // Added courses leave the list, so trying again only redoes the ones that failed.
            for course in found ?? [] where selected.contains(course.id) {
                do {
                    try await store.createCourse(name: course.name, code: course.code, term: course.term, syllabus: nil, materials: [])
                    found?.removeAll { $0.id == course.id }
                    selected.remove(course.id)
                } catch {
                    errorMessage = error.localizedDescription
                }
            }
            isSaving = false
            if selected.isEmpty { dismiss() }
        }
    }
}
