import { generateKeyPairSync } from "node:crypto";
import { SignJWT, createLocalJWKSet, type JWK } from "jose";
import { describe, expect, it } from "vitest";
import {
  GoogleIdTokenVerifier,
  InvalidIdTokenError,
  MicrosoftIdTokenVerifier,
  UnverifiedEmailError,
} from "../../src/auth/id-tokens.js";

// ID tokens come from Google and Microsoft, signed with keys they publish. Here a key pair made for the test stands
// in for the provider's, published to the verifier as a local key set the way the real one is fetched.

const NOW = new Date("2026-12-03T12:00:00.000Z");
const nowSeconds = Math.floor(NOW.getTime() / 1000);

const GOOGLE_CLIENT_ID = "951212059205-bd3vg171kgug4ephnndqph72doghimlr.apps.googleusercontent.com";
const MICROSOFT_CLIENT_ID = "05bb9039-dc7a-44e7-a85f-74481d6eba4e";
/** Every personal Microsoft account signs in through this one tenant. */
const CONSUMER_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";
/** Some university's directory. */
const WORK_TENANT = "11111111-2222-3333-4444-555555555555";
const OTHER_TENANT = "66666666-7777-8888-9999-000000000000";

const providerKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const attackerKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = "provider-key-1";

const keySet = createLocalJWKSet({
  keys: [{ ...(providerKeys.publicKey.export({ format: "jwk" }) as JWK), kid: KID, alg: "RS256", use: "sig" }],
});

type SignOptions = {
  key?: Parameters<SignJWT["sign"]>[0];
  alg?: string;
  kid?: string;
  /** Epoch seconds. null leaves the expiry out. */
  expiresAt?: number | null;
};

/** A token as the provider (or, with other options, an attacker) would make it. Every claim is given explicitly. */
async function sign(claims: Record<string, unknown>, options: SignOptions = {}): Promise<string> {
  const jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: options.alg ?? "RS256", kid: options.kid ?? KID, typ: "JWT" })
    .setIssuedAt(nowSeconds);
  const expiresAt = options.expiresAt === undefined ? nowSeconds + 3600 : options.expiresAt;
  if (expiresAt !== null) {
    jwt.setExpirationTime(expiresAt);
  }
  return jwt.sign(options.key ?? providerKeys.privateKey);
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const unsigned = (claims: Record<string, unknown>) =>
  `${encode({ alg: "none", typ: "JWT" })}.${encode({ iat: nowSeconds, exp: nowSeconds + 3600, ...claims })}.`;

/** Signed with HS256, using the provider's public key as the shared secret: the algorithm-confusion attack. */
const hsSignedWithPublicKey = (claims: Record<string, unknown>) =>
  sign(claims, {
    alg: "HS256",
    key: new TextEncoder().encode(providerKeys.publicKey.export({ type: "spki", format: "pem" }) as string),
  });

// ---------------------------------------------------------------------------------------------------------------

describe("GoogleIdTokenVerifier", () => {
  const verifier = (now: () => Date = () => NOW) =>
    new GoogleIdTokenVerifier({ clientId: GOOGLE_CLIENT_ID, keys: keySet, now });

  const claims = {
    iss: "https://accounts.google.com",
    aud: GOOGLE_CLIENT_ID,
    sub: "110169484474386276334",
    email: "ada@gmail.com",
    email_verified: true,
    given_name: "Ada",
    family_name: "Lovelace",
  };

  it("accepts a token Google made for this app, and returns who it is for", async () => {
    await expect(verifier().verify(await sign(claims))).resolves.toEqual({
      provider: "google",
      subject: "110169484474386276334",
      email: "ada@gmail.com",
      firstName: "Ada",
      lastName: "Lovelace",
    });
  });

  it("accepts Google's other spelling of its issuer, without the scheme", async () => {
    const identity = await verifier().verify(await sign({ ...claims, iss: "accounts.google.com" }));

    expect(identity.subject).toBe("110169484474386276334");
  });

  it("returns no names when the token has none, so the client can supply them", async () => {
    const { given_name: _given, family_name: _family, ...noNames } = claims;

    const identity = await verifier().verify(await sign(noNames));

    expect(identity.firstName).toBeUndefined();
    expect(identity.lastName).toBeUndefined();
  });

  it("accepts a token right up to the moment it expires", async () => {
    const token = await sign(claims, { expiresAt: nowSeconds + 60 });
    const justBefore = new Date(NOW.getTime() + 59_000);

    await expect(verifier(() => justBefore).verify(token)).resolves.toMatchObject({ provider: "google" });
  });

  describe("refuses a token that is not good, with InvalidIdTokenError", () => {
    it.each<[string, () => Promise<string>]>([
      ["made for another app (another client id)", () => sign({ ...claims, aud: "someone-else.apps.googleusercontent.com" })],
      ["from another issuer", () => sign({ ...claims, iss: "https://evil.example.com" })],
      ["from Microsoft rather than Google", () => sign({ ...claims, iss: `https://login.microsoftonline.com/${WORK_TENANT}/v2.0` })],
      ["that has expired", () => sign(claims, { expiresAt: nowSeconds - 1 })],
      ["with no expiry, which would last forever", () => sign(claims, { expiresAt: null })],
      ["signed by a key that is not Google's", () => sign(claims, { key: attackerKeys.privateKey })],
      ["unsigned (alg none)", async () => unsigned(claims)],
      ["signed with HS256 using Google's public key as the secret", () => hsSignedWithPublicKey(claims)],
      ["with no subject", () => sign({ ...claims, sub: undefined })],
      ["with an empty subject", () => sign({ ...claims, sub: "" })],
      ["that is not a JWT at all", async () => "not-a-jwt"],
    ])("a token %s", async (_label, makeToken) => {
      await expect(verifier().verify(await makeToken())).rejects.toThrow(InvalidIdTokenError);
    });

    it("a token whose body was changed after signing", async () => {
      const [header, , signature] = (await sign(claims)).split(".");
      const body = encode({ ...claims, iat: nowSeconds, exp: nowSeconds + 3600, email: "someone-else@gmail.com" });

      await expect(verifier().verify(`${header}.${body}.${signature}`)).rejects.toThrow(InvalidIdTokenError);
    });
  });

  describe("refuses a good token whose email Google has not verified, with UnverifiedEmailError", () => {
    it.each<[string, Record<string, unknown>]>([
      ["email_verified is false", { ...claims, email_verified: false }],
      ["email_verified is missing", { ...claims, email_verified: undefined }],
      ["there is no email", { ...claims, email: undefined }],
    ])("when %s", async (_label, tokenClaims) => {
      await expect(verifier().verify(await sign(tokenClaims))).rejects.toThrow(UnverifiedEmailError);
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe("MicrosoftIdTokenVerifier", () => {
  const verifier = (now: () => Date = () => NOW) =>
    new MicrosoftIdTokenVerifier({ clientId: MICROSOFT_CLIENT_ID, keys: keySet, now });

  // the app accepts any tenant, so the issuer is checked against the tenant the token says it came from
  const issuerFor = (tenant: string) => `https://login.microsoftonline.com/${tenant}/v2.0`;

  const workClaims = {
    iss: issuerFor(WORK_TENANT),
    aud: MICROSOFT_CLIENT_ID,
    tid: WORK_TENANT,
    sub: "AAAAAAAAAAAAAAAAAAAAAIkzqFVrSaSaFHy782bbtaQ",
    email: "ada@university.edu",
    xms_edov: true,
    given_name: "Ada",
    family_name: "Lovelace",
  };

  const personalClaims = {
    iss: issuerFor(CONSUMER_TENANT),
    aud: MICROSOFT_CLIENT_ID,
    tid: CONSUMER_TENANT,
    sub: "AAAAAAAAAAAAAAAAAAAAAPersonalAccountSubject",
    email: "ada@outlook.com",
    given_name: "Ada",
    family_name: "Lovelace",
  };

  it("accepts a token Microsoft made for this app, and returns who it is for", async () => {
    await expect(verifier().verify(await sign(workClaims))).resolves.toEqual({
      provider: "microsoft",
      subject: "AAAAAAAAAAAAAAAAAAAAAIkzqFVrSaSaFHy782bbtaQ",
      email: "ada@university.edu",
      firstName: "Ada",
      lastName: "Lovelace",
    });
  });

  it("returns no names when the token has none, so the client can supply them", async () => {
    const { given_name: _given, family_name: _family, ...noNames } = workClaims;

    const identity = await verifier().verify(await sign({ ...noNames, name: "Ada Lovelace" }));

    expect(identity.firstName).toBeUndefined();
    expect(identity.lastName).toBeUndefined();
  });

  describe("chooses an email it can trust", () => {
    it("prefers verified_primary_email over everything else", async () => {
      const identity = await verifier().verify(
        await sign({ ...workClaims, xms_edov: false, verified_primary_email: "ada.lovelace@university.edu" }),
      );

      expect(identity.email).toBe("ada.lovelace@university.edu");
    });

    it("takes the first verified_primary_email when the claim is a list", async () => {
      const identity = await verifier().verify(
        await sign({ ...workClaims, verified_primary_email: ["ada.lovelace@university.edu", "ada2@university.edu"] }),
      );

      expect(identity.email).toBe("ada.lovelace@university.edu");
    });

    it("takes email when xms_edov says the email's domain is verified", async () => {
      const identity = await verifier().verify(await sign(workClaims));

      expect(identity.email).toBe("ada@university.edu");
    });

    it("takes email from a personal account even without xms_edov, since Microsoft verifies those at sign-up", async () => {
      const identity = await verifier().verify(await sign(personalClaims));

      expect(identity.email).toBe("ada@outlook.com");
    });

    it.each<[string, Record<string, unknown>]>([
      ["a work account whose email domain is not verified", { ...workClaims, xms_edov: false }],
      ["a work account that says nothing about its email domain", { ...workClaims, xms_edov: undefined }],
      ["a work account with no email at all", { ...workClaims, email: undefined, xms_edov: undefined }],
      ["a personal account with no email at all", { ...personalClaims, email: undefined }],
      ["an empty verified_primary_email and nothing else", { ...workClaims, verified_primary_email: [], xms_edov: false }],
    ])("refuses %s, with UnverifiedEmailError", async (_label, tokenClaims) => {
      await expect(verifier().verify(await sign(tokenClaims))).rejects.toThrow(UnverifiedEmailError);
    });
  });

  describe("refuses a token that is not good, with InvalidIdTokenError", () => {
    it.each<[string, () => Promise<string>]>([
      ["made for another app (another client id)", () => sign({ ...workClaims, aud: "00000000-0000-0000-0000-000000000000" })],
      ["whose issuer is a different tenant from its tid", () => sign({ ...workClaims, iss: issuerFor(OTHER_TENANT) })],
      ["from another host, even with the right tenant", () => sign({ ...workClaims, iss: `https://evil.example.com/${WORK_TENANT}/v2.0` })],
      ["from the old v1 endpoint", () => sign({ ...workClaims, iss: `https://sts.windows.net/${WORK_TENANT}/` })],
      ["from Google rather than Microsoft", () => sign({ ...workClaims, iss: "https://accounts.google.com" })],
      ["with no tenant", () => sign({ ...workClaims, tid: undefined })],
      ["that has expired", () => sign(workClaims, { expiresAt: nowSeconds - 1 })],
      ["with no expiry, which would last forever", () => sign(workClaims, { expiresAt: null })],
      ["signed by a key that is not Microsoft's", () => sign(workClaims, { key: attackerKeys.privateKey })],
      ["unsigned (alg none)", async () => unsigned(workClaims)],
      ["signed with HS256 using Microsoft's public key as the secret", () => hsSignedWithPublicKey(workClaims)],
      ["with no subject", () => sign({ ...workClaims, sub: undefined })],
      ["that is not a JWT at all", async () => "not-a-jwt"],
    ])("a token %s", async (_label, makeToken) => {
      await expect(verifier().verify(await makeToken())).rejects.toThrow(InvalidIdTokenError);
    });
  });
});
