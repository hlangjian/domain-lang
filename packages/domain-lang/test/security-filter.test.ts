import { describe, expect, it } from "vitest";
import { validate } from "@scalar/openapi-parser";
import {
  analyzeProgram,
  api,
  apiKeySecurity,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  generateOpenApi32,
  openIdConnectSecurity,
  scalar,
  securityFilter,
} from "../src/index.js";

describe("API-scoped security filters", () => {
  it("merges multiple filters as AND and leaves uncovered endpoints public", async () => {
    const getTicket = endpoint("/tickets/{id}", {
      name: "getTicket",
      method: "GET",
      request: { path: { id: scalar("uuid") } },
      responses: {
        Ok: { statusCode: 200, contentType: "application/json", body: scalar("string") },
      },
    });
    const ping = endpoint("/ping", {
      name: "ping",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const ApiKeyAuth = apiKeySecurity({
      name: "ApiKeyAuth",
      in: "header",
      parameterName: "X-API-Key",
    });
    const OidcAuth = openIdConnectSecurity({
      name: "Oidc",
      scopes: ["tickets.read"] as const,
    });
    const CombinedApi = api({
      name: "CombinedApi",
      endpoints: [getTicket, ping],
      securityFilters: [
        securityFilter(ApiKeyAuth, { endpoints: [getTicket] }),
        securityFilter(OidcAuth, {
          endpoints: [getTicket],
          scopes: ["tickets.read"],
          accessToken: { format: "opaque" },
        }),
      ],
    });
    const tickets = defineModule({
      name: "tickets",
      declarations: [],
      endpoints: [getTicket, ping],
      apis: [CombinedApi],
    });
    const SupportBoundary = defineBoundary({
      name: "support",
      modules: [tickets],
      exportedApis: [CombinedApi],
    });
    const analysis = analyzeProgram(defineProgram([SupportBoundary]));
    expect(analysis.diagnostics).toEqual([]);
    expect(() => generateOpenApi32(analysis)).toThrow(/openIdConnectUrl/);
    const [generated] = generateOpenApi32(analysis, {
      openIdConnectUrls: { Oidc: "https://auth.example.com/.well-known/openid-configuration" },
    });
    expect((await validate(generated.document)).valid).toBe(true);
    expect(generated.document.security).toBeUndefined();
    const paths = generated.document.paths as Record<string, Record<string, any>>;
    expect(paths["/tickets/{id}"].get.security).toEqual([
      { ApiKeyAuth: [], Oidc: ["tickets.read"] },
    ]);
    expect(paths["/ping"].get.security).toBeUndefined();
    const [filterIR] = analysis.modules.get("support/tickets.domain")!.ir.apis![0]
      .securityFilters!.slice(-1);
    expect(filterIR).toMatchObject({
      schemeName: "Oidc",
      endpointIds: ["support/tickets.domain#getTicket"],
      scopes: ["tickets.read"],
      accessToken: { format: "opaque" },
    });
  });

  it("allows OIDC authentication with an empty scope list", async () => {
    const getProfile = endpoint("/profile", {
      name: "getProfile",
      method: "GET",
      responses: {
        Ok: { statusCode: 200, contentType: "application/json", body: scalar("string") },
      },
    });
    const OidcAuth = openIdConnectSecurity({ name: "OidcCareless" });
    const ProfileApi = api({
      name: "ProfileApi",
      endpoints: [getProfile],
      securityFilters: [
        securityFilter(OidcAuth, { endpoints: [getProfile], scopes: [] }),
      ],
    });
    const profile = defineModule({
      name: "profile",
      declarations: [],
      endpoints: [getProfile],
      apis: [ProfileApi],
    });
    const IdentityBoundary = defineBoundary({
      name: "identity",
      modules: [profile],
      exportedApis: [ProfileApi],
    });
    const analysis = analyzeProgram(defineProgram([IdentityBoundary]));
    const [generated] = generateOpenApi32(analysis, {
      openIdConnectUrls: { OidcCareless: "https://auth.example.com/.well-known/openid-configuration" },
    });
    expect((generated.document.paths["/profile"] as any).get.security).toEqual([
      { OidcCareless: [] },
    ]);
    expect((await validate(generated.document)).valid).toBe(true);
  });

  it("generates only APIs explicitly exported by a boundary", () => {
    const first = endpoint("/first", {
      name: "first",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const second = endpoint("/second", {
      name: "second",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const CustomerApi = api({ name: "CustomerApi", endpoints: [first] });
    const AdminApi = api({ name: "AdminApi", endpoints: [second] });
    const InternalApi = api({ name: "InternalApi", endpoints: [first] });
    const tickets = defineModule({
      name: "tickets",
      declarations: [],
      endpoints: [first, second],
      apis: [CustomerApi, AdminApi, InternalApi],
    });
    const SupportBoundary = defineBoundary({
      name: "support",
      modules: [tickets],
      exportedApis: [CustomerApi, AdminApi],
    });
    const analysis = analyzeProgram(defineProgram([SupportBoundary]));
    expect(analysis.diagnostics).toEqual([]);
    expect(
      generateOpenApi32(analysis)
        .map(file => file.apiName)
        .sort()
    ).toEqual(["AdminApi", "CustomerApi"]);
  });

  it("applies filters independently to the same endpoint in different APIs", () => {
    const getStatus = endpoint("/status", {
      name: "getStatus",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    const ApiKeyAuth = apiKeySecurity({
      name: "ApiKeyAuth",
      in: "header",
      parameterName: "X-API-Key",
    });
    const OidcAuth = openIdConnectSecurity({
      name: "Oidc",
      scopes: ["status.read"] as const,
    });
    const CustomerApi = api({
      name: "CustomerStatusApi",
      endpoints: [getStatus],
      securityFilters: [
        securityFilter(OidcAuth, {
          endpoints: [getStatus],
          scopes: ["status.read"],
        }),
      ],
    });
    const AdminApi = api({
      name: "AdminStatusApi",
      endpoints: [getStatus],
      securityFilters: [
        securityFilter(ApiKeyAuth, { endpoints: [getStatus] }),
        securityFilter(OidcAuth, {
          endpoints: [getStatus],
          scopes: ["status.read"],
        }),
      ],
    });
    const status = defineModule({
      name: "status",
      declarations: [],
      endpoints: [getStatus],
      apis: [CustomerApi, AdminApi],
    });
    const SupportBoundary = defineBoundary({
      name: "support",
      modules: [status],
      exportedApis: [CustomerApi, AdminApi],
    });
    const [adminDoc, customerDoc] = generateOpenApi32(
      analyzeProgram(defineProgram([SupportBoundary])),
      { openIdConnectUrls: { Oidc: "https://auth.example.com/.well-known/openid-configuration" } }
    ).sort((left, right) => left.apiName.localeCompare(right.apiName));
    expect(adminDoc.document.paths["/status"]).toMatchObject({
      get: {
        security: [{ ApiKeyAuth: [], Oidc: ["status.read"] }],
      },
    });
    expect(customerDoc.document.paths["/status"]).toMatchObject({
      get: {
        security: [{ Oidc: ["status.read"] }],
      },
    });
    expect(Object.keys(customerDoc.document.components.securitySchemes ?? {})).toEqual([
      "Oidc",
    ]);
    expect(Object.keys(adminDoc.document.components.securitySchemes ?? {}).sort()).toEqual([
      "ApiKeyAuth",
      "Oidc",
    ]);
  });
});
