import { describe, expect, it } from "vitest";
import { analyzeProgram, generateOpenApi32 } from "../src/index.js";
import inventory from "../examples/dx/01-inventory.js";
import ticketApi from "../examples/dx/02-ticket-api.js";
import boundaries from "../examples/dx/03-boundaries.js";

describe("DX examples", () => {
  it.each([
    ["01-inventory", inventory],
    ["02-ticket-api", ticketApi],
    ["03-boundaries", boundaries],
  ])("analyzes %s without diagnostics", (_name, program) => {
    const analysis = analyzeProgram(program);
    expect(analysis.diagnostics).toEqual([]);
  });

  it("generates the metadata/security API example", () => {
    const analysis = analyzeProgram(ticketApi);
    const [generated] = generateOpenApi32(analysis, {
      apiVersion: "1.0.0",
      openIdConnectUrls: {
        Oidc: "https://accounts.example.com/.well-known/openid-configuration",
      },
    });
    expect(generated.path).toBe("TicketApi.openapi.json");
    expect(generated.document.components.securitySchemes).toBeDefined();
    expect(generated.document.security).toBeUndefined();
    const getTicket = (generated.document.paths["/tickets/{ticketId}"] as any).get;
    expect(getTicket.security).toEqual([
      { ApiKeyAuth: [], Oidc: ["tickets.read"] },
    ]);
    const listTickets = (generated.document.paths["/tickets"] as any).get;
    expect(listTickets.operationId).toBe("support.listTickets");
    expect(listTickets.security).toEqual([{ ApiKeyAuth: [] }]);
    const apiIR = analysis.modules.get("support/tickets.domain")!.ir.apis?.[0];
    expect(apiIR?.securityFilters).toEqual([
      {
        schemeName: "ApiKeyAuth",
        endpointIds: [
          "support/tickets.domain#getTicket",
          "support/tickets.domain#listTickets",
        ],
        scopes: [],
      },
      {
        schemeName: "Oidc",
        endpointIds: ["support/tickets.domain#getTicket"],
        scopes: ["tickets.read"],
        accessToken: { format: "jwt" },
      },
    ]);
  });
});
