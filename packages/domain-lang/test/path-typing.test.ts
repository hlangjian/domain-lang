import { describe, expect, it } from "vitest";
import {
  analyzeProgram,
  api,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  scalar,
} from "../src/index.js";

describe("endpoint path typing", () => {
  it("infers path variable keys from a string literal path", () => {
    const getOrderLine = endpoint("/orders/{orderId}/lines/{lineId}", {
      name: "getOrderLine",
      method: "GET",
      request: {
        path: {
          orderId: scalar("uuid"),
          lineId: scalar("uuid"),
        },
      },
      responses: { Ok: { statusCode: 204 } },
    });
    const LinesApi = api({ name: "LinesApi", endpoints: [getOrderLine] });
    const lines = defineModule({
      name: "lines",
      declarations: [],
      endpoints: [getOrderLine],
      apis: [LinesApi],
    });
    const program = defineProgram([
      defineBoundary({ name: "shop", modules: [lines], exportedApis: [LinesApi] }),
    ]);
    expect(analyzeProgram(program).diagnostics).toEqual([]);
  });

  it("does not require request.path when the path has no variables", () => {
    const ping = endpoint("/ping", {
      name: "ping",
      method: "GET",
      responses: { Ok: { statusCode: 204 } },
    });
    expect(ping.path).toBe("/ping");
  });

  it("rejects missing, misspelled, and extra path variables at compile time", () => {
    function compileOnly() {
      // @ts-expect-error -- ticketId is missing from request.path
      endpoint("/tickets/{ticketId}", {
        name: "getTicket",
        method: "GET",
        responses: { Ok: { statusCode: 200 } },
      });

      endpoint("/tickets/{ticketId}", {
        name: "getTicket",
        method: "GET",
        request: {
          path: {
            // @ts-expect-error -- path declares ticketId, not id
            id: scalar("uuid"),
          },
        },
        responses: { Ok: { statusCode: 200 } },
      });

      endpoint("/tickets/{ticketId}", {
        name: "getTicket",
        method: "GET",
        request: {
          path: {
            ticketId: scalar("uuid"),
            // @ts-expect-error -- extra path variables are rejected
            tenantId: scalar("uuid"),
          },
        },
        responses: { Ok: { statusCode: 200 } },
      });
    }
    void compileOnly;
  });
});
