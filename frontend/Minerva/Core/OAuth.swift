//
//  OAuth.swift
//  Minerva
//
//  Gets an ID token from Google or Microsoft. The API turns it into a Minerva session.
//

import GoogleSignIn
import MSAL
import UIKit

enum OAuthProvider: String, CaseIterable, Identifiable {
    case google, microsoft

    var id: String { rawValue }
    var name: String { self == .google ? "Google" : "Microsoft" }
}

/// What a provider told us about the student. The names are only used by the API for a new account.
struct OAuthCredential: Identifiable {
    let provider: OAuthProvider
    let idToken: String
    var firstName: String?
    var lastName: String?

    var id: String { idToken }
}

/// Client ids are not secrets. The matching URL schemes are in `Info.plist`.
private enum OAuthConfig {
    static let googleClientID = "951212059205-bd3vg171kgug4ephnndqph72doghimlr.apps.googleusercontent.com"
    static let microsoftClientID = "05bb9039-dc7a-44e7-a85f-74481d6eba4e"
    static let microsoftAuthority = "https://login.microsoftonline.com/common"
    static let microsoftRedirectURI = "msauth.com.joshuanovak.Minerva://auth"
}

/// Shows a provider's sign-in screen. The provider's SDK is signed out again straight away: Minerva keeps its own
/// session, and the next sign-in should let the student pick an account.
enum OAuthSignIn {
    /// `nil` means the student closed the provider's screen.
    static func credential(from provider: OAuthProvider) async throws -> OAuthCredential? {
        guard let presenter = topViewController() else { throw failure(provider) }
        switch provider {
        case .google: return try await google(presenter)
        case .microsoft: return try await microsoft(presenter)
        }
    }

    /// Hands a redirect back to whichever SDK is waiting for it.
    static func handle(_ url: URL) {
        if !GIDSignIn.sharedInstance.handle(url) {
            MSALPublicClientApplication.handleMSALResponse(url, sourceApplication: nil)
        }
    }

    private static func google(_ presenter: UIViewController) async throws -> OAuthCredential? {
        let google = GIDSignIn.sharedInstance
        google.configuration = GIDConfiguration(clientID: OAuthConfig.googleClientID)
        do {
            // Asks for `openid email profile` by default.
            let user = try await google.signIn(withPresenting: presenter).user
            defer { google.signOut() }
            guard let idToken = user.idToken?.tokenString else { throw failure(.google) }
            return OAuthCredential(provider: .google, idToken: idToken, firstName: user.profile?.givenName, lastName: user.profile?.familyName)
        } catch let error as NSError where error.domain == kGIDSignInErrorDomain && error.code == GIDSignInError.canceled.rawValue {
            return nil
        }
    }

    private static func microsoft(_ presenter: UIViewController) async throws -> OAuthCredential? {
        do {
            let authority = try MSALAADAuthority(url: URL(string: OAuthConfig.microsoftAuthority)!)
            let application = try MSALPublicClientApplication(configuration: MSALPublicClientApplicationConfig(
                clientId: OAuthConfig.microsoftClientID,
                redirectUri: OAuthConfig.microsoftRedirectURI,
                authority: authority
            ))
            // MSAL adds `openid` and `profile` itself, and refuses them if they are listed here.
            let parameters = MSALInteractiveTokenParameters(
                scopes: ["email"],
                webviewParameters: MSALWebviewParameters(authPresentationViewController: presenter)
            )
            parameters.promptType = .selectAccount
            let result = try await application.acquireToken(with: parameters)
            defer { try? application.remove(result.account) }
            guard let idToken = result.idToken else { throw failure(.microsoft) }
            let claims = result.account.accountClaims
            return OAuthCredential(provider: .microsoft, idToken: idToken, firstName: claims?["given_name"] as? String, lastName: claims?["family_name"] as? String)
        } catch let error as NSError where error.domain == MSALErrorDomain && error.code == MSALError.userCanceled.rawValue {
            return nil
        } catch let error as NSError where error.domain == MSALErrorDomain {
            // MSAL's own descriptions are written for developers.
            throw failure(.microsoft)
        }
    }

    private static func failure(_ provider: OAuthProvider) -> APIError {
        APIError(status: 0, message: "Couldn't sign in with \(provider.name). Try again.")
    }

    private static func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
        var controller = scene?.keyWindow?.rootViewController
        while let presented = controller?.presentedViewController { controller = presented }
        return controller
    }
}
