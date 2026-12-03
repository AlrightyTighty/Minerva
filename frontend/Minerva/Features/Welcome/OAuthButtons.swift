//
//  OAuthButtons.swift
//  Minerva
//

import SwiftUI

/// "Continue with Google / Microsoft". Signs in, or makes the account the first time.
struct OAuthButtons: View {
    @Environment(AppStore.self) private var store
    /// Shared with the screen, so only one way of signing in runs at a time.
    @Binding var isWorking: Bool
    @Binding var errorMessage: String?

    @State private var active: OAuthProvider?
    /// Set when a new account needs a name and the provider gave none.
    @State private var needsName: OAuthCredential?

    var body: some View {
        VStack(spacing: 12) {
            ForEach(OAuthProvider.allCases) { provider in
                Button {
                    signIn(with: provider)
                } label: {
                    if active == provider { ProgressView() } else { Text("Continue with \(provider.name)") }
                }
                .buttonStyle(.secondary)
                .disabled(isWorking)
            }
        }
        .sheet(item: $needsName) { NameSheet(credential: $0) }
    }

    private func signIn(with provider: OAuthProvider) {
        isWorking = true
        active = provider
        errorMessage = nil
        Task {
            var credential: OAuthCredential?
            do {
                credential = try await OAuthSignIn.credential(from: provider)
                if let credential { try await store.signIn(with: credential) }
            } catch let error as APIError where error.isMissingName {
                needsName = credential
            } catch {
                errorMessage = error.localizedDescription
            }
            active = nil
            isWorking = false
        }
    }
}

/// Asks for the name a new account needs, then finishes signing in with the same ID token.
private struct NameSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let credential: OAuthCredential

    @State private var firstName: String
    @State private var lastName: String
    @State private var isWorking = false
    @State private var errorMessage: String?

    init(credential: OAuthCredential) {
        self.credential = credential
        _firstName = State(initialValue: credential.firstName ?? "")
        _lastName = State(initialValue: credential.lastName ?? "")
    }

    private var canSubmit: Bool { !firstName.trimmed.isEmpty && !lastName.trimmed.isEmpty && !isWorking }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("\(credential.provider.name) didn't share your full name. Enter it to finish creating your account.")
                        .foregroundStyle(Color.subtleText)
                    LabeledField(label: "First name") {
                        TextField("First name", text: $firstName)
                            .textFieldStyle(.minerva)
                            .textContentType(.givenName)
                    }
                    LabeledField(label: "Last name") {
                        TextField("Last name", text: $lastName)
                            .textFieldStyle(.minerva)
                            .textContentType(.familyName)
                    }
                    if let errorMessage { ErrorBanner(message: errorMessage) }
                    Button {
                        submit()
                    } label: {
                        if isWorking { ProgressView().tint(Color.onBrand) } else { Text("Create account") }
                    }
                    .buttonStyle(.primary)
                    .disabled(!canSubmit)
                }
                .padding(20)
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle("Your name")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func submit() {
        isWorking = true
        errorMessage = nil
        var named = credential
        named.firstName = firstName
        named.lastName = lastName
        Task {
            do {
                try await store.signIn(with: named)
            } catch {
                errorMessage = error.localizedDescription
            }
            isWorking = false
        }
    }
}
