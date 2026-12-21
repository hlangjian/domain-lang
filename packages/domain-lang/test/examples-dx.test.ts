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
    const [generated] = generateOpenApi32(analyzeProgram(ticketApi), {
      apiVersion: "1.0.0",
    });
    expect(generated.path).toBe("TicketApi.openapi.json");
    expect(generated.document.components.securitySchemes).toBeDefined();
    expect(generated.document.security).toEqual([{ ApiKeyAuth: [] }]);
    const listTickets = (generated.document.paths["/tickets"] as any).get;
    expect(listTickets.operationId).toBe("support.listTickets");
    expect(listTickets.security).toEqual([{ Oidc: ["tickets.read"] }]);
  });
});
