import { isPrivateOrReservedIp, validateOutboundUrl } from "../../src/utils/ssrfGuard.js";
import { hasPermission, PERMISSIONS, ROLES } from "../../src/utils/rbac.js";
import { createEndpointSchema } from "../../src/validators/endpointValidator.js";
import { encryptSecret, decryptSecret, maskAuthConfig } from "../../src/utils/crypto.js";

describe("SSRF Protection, RBAC, Crypto & Input Validation", () => {
  test("blocks private, loopback, link-local, metadata, and IPv6 reserved IPs", () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.5",
      "172.16.10.1",
      "192.168.1.1",
      "169.254.169.254",
      "::1",
      "fe80::1",
      "fc00::1",
      "::ffff:127.0.0.1",
    ]) {
      expect(isPrivateOrReservedIp(ip)).toBe(true);
    }
    expect(isPrivateOrReservedIp("8.8.8.8")).toBe(false);
  });

  test("rejects unsafe protocols, credentials in URL, private DNS rebinding, and blocked ports", async () => {
    await expect(validateOutboundUrl("ftp://example.com/file")).rejects.toThrow(/HTTP and HTTPS/);
    await expect(validateOutboundUrl("https://user:pass@example.com/health")).rejects.toThrow(/credentials/);
    await expect(validateOutboundUrl("https://example.com:3306/")).rejects.toThrow(/port/);
    await expect(
      validateOutboundUrl("https://rebind.test/health", {
        allowedHosts: [],
        dnsLookup: async () => [{ address: "169.254.169.254", family: 4 }],
      }),
    ).rejects.toThrow(/private\/reserved IP/);
    // Fail closed when DNS fails
    await expect(
      validateOutboundUrl("https://nonexistent.invalid/health", {
        allowedHosts: [],
        dnsLookup: async () => {
          throw new Error("ENOTFOUND");
        },
      }),
    ).rejects.toThrow(/failing closed/);
  });

  test("permits valid public HTTPS URL resolving to public IP and controlled demo URL", async () => {
    const pub = await validateOutboundUrl("https://api.public.example/health", {
      allowedHosts: [],
      dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }],
    });
    expect(pub.hostname).toBe("api.public.example");
    expect(pub.isDemoTarget).toBe(false);

    const demo = await validateOutboundUrl("http://127.0.0.1:5060/api/payments/health");
    expect(demo.isDemoTarget).toBe(true);
  });

  test("enforces RBAC role permissions accurately", () => {
    expect(hasPermission(ROLES.ADMIN, PERMISSIONS.MEMBERS_MANAGE)).toBe(true);
    expect(hasPermission(ROLES.DEVELOPER, PERMISSIONS.ENDPOINT_WRITE)).toBe(true);
    expect(hasPermission(ROLES.DEVELOPER, PERMISSIONS.MEMBERS_MANAGE)).toBe(false);
    expect(hasPermission(ROLES.VIEWER, PERMISSIONS.ENDPOINT_READ)).toBe(true);
    expect(hasPermission(ROLES.VIEWER, PERMISSIONS.ENDPOINT_WRITE)).toBe(false);
    expect(hasPermission(ROLES.VIEWER, PERMISSIONS.AI_ACCESS)).toBe(false);
  });

  test("requires explicit opt-in for scheduled mutating HTTP methods", () => {
    const fail = createEndpointSchema.safeParse({
      name: "Create Order",
      url: "https://api.example.com/orders",
      method: "POST",
      enabled: true,
      allowMutatingSchedule: false,
    });
    expect(fail.success).toBe(false);

    const pass = createEndpointSchema.safeParse({
      name: "Create Order",
      url: "https://api.example.com/orders",
      method: "POST",
      enabled: true,
      allowMutatingSchedule: true,
    });
    expect(pass.success).toBe(true);
  });

  test("encrypts and masks endpoint auth credentials cleanly", () => {
    const secret = { token: "sk_live_very_secret_token_98765" };
    const encrypted = encryptSecret(secret);
    expect(encrypted).not.toContain("sk_live");
    expect(JSON.parse(decryptSecret(encrypted))).toEqual(secret);

    const masked = maskAuthConfig("BEARER", secret);
    expect(masked.token).not.toContain("very_secret");
    expect(masked.hasToken).toBe(true);
  });
});
