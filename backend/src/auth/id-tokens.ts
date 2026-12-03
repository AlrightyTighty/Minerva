import { decodeJwt, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";

/** The ID token cannot be trusted, for any reason. Deliberately says nothing about which. */
export class InvalidIdTokenError extends Error {
  constructor() {
    super("Invalid ID token");
  }
}

/** The ID token is good, but it carries no email the provider vouches for, and every account needs one. */
export class UnverifiedEmailError extends Error {
  constructor() {
    super("Your account with this provider has no verified email");
  }
}

export type OAuthProvider = "google" | "microsoft";

/** Who an ID token says the person is. */
export interface VerifiedIdentity {
  provider: OAuthProvider;
  /** The provider's stable id for the person, unique per provider. Never their email, which can change. */
  subject: string;
  /** An email the provider has verified. As the provider gave it: not yet lowercased. */
  email: string;
  firstName?: string;
  lastName?: string;
}

export interface IdTokenVerifier {
  verify(idToken: string): Promise<VerifiedIdentity>;
}

export interface IdTokenVerifierConfig {
  /** The client id this app is registered under. Tokens made for any other app are refused. */
  clientId: string;
  /** The provider's signing keys: `createRemoteJWKSet` in production, a local set in tests. */
  keys: JWTVerifyGetKey;
  now?: () => Date;
}

// both providers sign ID tokens with RS256. Accepting only that rules out `none` and the HS256 confusion attack
const ALGORITHMS = ["RS256"];

const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

/** Every personal Microsoft account signs in through this tenant. */
export const MICROSOFT_CONSUMER_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";
const TENANT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
export const MICROSOFT_JWKS_URL = "https://login.microsoftonline.com/common/discovery/v2.0/keys";

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

/** Checks the signature, algorithm, issuer, audience and expiry. Anything wrong is an InvalidIdTokenError. */
async function verifySigned(
  idToken: string,
  config: IdTokenVerifierConfig,
  issuer: string | string[],
): Promise<JWTPayload & { sub: string }> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(idToken, config.keys, {
      algorithms: ALGORITHMS,
      issuer,
      audience: config.clientId,
      currentDate: (config.now ?? (() => new Date()))(),
      requiredClaims: ["sub", "exp"],
    }));
  } catch {
    throw new InvalidIdTokenError();
  }
  const sub = text(payload.sub);
  if (!sub) {
    throw new InvalidIdTokenError();
  }
  return { ...payload, sub };
}

const names = (payload: JWTPayload) => ({
  firstName: text(payload.given_name),
  lastName: text(payload.family_name),
});

export class GoogleIdTokenVerifier implements IdTokenVerifier {
  constructor(private readonly config: IdTokenVerifierConfig) {}

  async verify(idToken: string): Promise<VerifiedIdentity> {
    const payload = await verifySigned(idToken, this.config, GOOGLE_ISSUERS);

    const email = text(payload.email);
    if (!email || payload.email_verified !== true) {
      throw new UnverifiedEmailError();
    }
    return { provider: "google", subject: payload.sub, email, ...names(payload) };
  }
}

/**
 * Accepts personal accounts and any work or school tenant. Each tenant has its own issuer, so the issuer the token
 * must have is worked out from the tenant it names, before the signature is checked.
 */
export class MicrosoftIdTokenVerifier implements IdTokenVerifier {
  constructor(private readonly config: IdTokenVerifierConfig) {}

  async verify(idToken: string): Promise<VerifiedIdentity> {
    let tenant: unknown;
    try {
      tenant = decodeJwt(idToken).tid;
    } catch {
      throw new InvalidIdTokenError();
    }
    if (typeof tenant !== "string" || !TENANT_ID.test(tenant)) {
      throw new InvalidIdTokenError();
    }

    const payload = await verifySigned(idToken, this.config, `https://login.microsoftonline.com/${tenant}/v2.0`);

    const email = trustedMicrosoftEmail(payload, tenant);
    if (!email) {
      throw new UnverifiedEmailError();
    }
    return { provider: "microsoft", subject: payload.sub, email, ...names(payload) };
  }
}

/**
 * Microsoft's `email` claim is not verified on its own, so it is only used when something vouches for it, in order:
 * `verified_primary_email` (a string or a list), `email` with `xms_edov` (the tenant has verified the email's
 * domain), or `email` on a personal account (Microsoft verifies those when the account is made).
 */
function trustedMicrosoftEmail(payload: JWTPayload, tenant: string): string | undefined {
  const primary = Array.isArray(payload.verified_primary_email)
    ? text(payload.verified_primary_email[0])
    : text(payload.verified_primary_email);
  if (primary) {
    return primary;
  }
  const email = text(payload.email);
  if (email && (payload.xms_edov === true || tenant.toLowerCase() === MICROSOFT_CONSUMER_TENANT)) {
    return email;
  }
  return undefined;
}
