import {
  alias,
  api,
  apiKeySecurity,
  defineBoundary,
  defineModule,
  defineProgram,
  endpoint,
  enumeration,
  error,
  list,
  model,
  openIdConnectSecurity,
  optional,
  scalar,
  securityFilter,
} from "domain-lang";

const TicketId = alias("TicketId", scalar("uuid"), {
  description: "Support ticket identifier.",
});
const Priority = enumeration("Priority", ["Low", "Normal", "Urgent"]);

const Ticket = model(
  "Ticket",
  {
    id: TicketId,
    title: scalar("string", {
      constraints: { minLength: 1, maxLength: 160 },
    }),
    priority: Priority,
    createdAt: scalar("instant"),
    tags: list(scalar("string")),
  },
  { description: "A customer support ticket." }
);

const TicketNotFound = error("TicketNotFound", { ticketId: TicketId });
const TicketPage = model("TicketPage", {
  items: list(Ticket),
  nextCursor: optional(scalar("string")),
});

const getTicket = endpoint("/tickets/{ticketId}", {
  name: "getTicket",
  summary: "Get one ticket",
  operationId: "support.getTicket",
  description: "Returns one ticket by its id.",
  tags: ["support"],
  method: "GET",
  request: {
    path: { ticketId: TicketId },
  },
  responses: {
    Ok: {
      statusCode: 200,
      contentType: "application/json",
      headers: { ETag: scalar("string") },
      body: Ticket,
    },
    NotFound: {
      statusCode: 404,
      contentType: "application/problem+json",
      body: TicketNotFound,
    },
  },
});

const listTickets = endpoint("/tickets", {
  name: "listTickets",
  summary: "List tickets",
  operationId: "support.listTickets",
  tags: ["support"],
  method: "GET",
  request: {
    query: {
      status: optional(Priority),
      limit: optional(scalar("int", {
        constraints: { minimum: 1, maximum: 100 },
      })),
    },
    headers: { "X-Request-ID": optional(scalar("uuid")) },
  },
  responses: {
    Ok: {
      statusCode: 200,
      contentType: "application/json",
      body: TicketPage,
    },
  },
});

const ApiKeyAuth = apiKeySecurity({
  name: "ApiKeyAuth",
  in: "header",
  parameterName: "X-API-Key",
  description: "A service API key.",
});
const OidcAuth = openIdConnectSecurity({
  name: "Oidc",
  // The discovery URL is supplied at deployment/OpenAPI-generation time.
  scopes: ["tickets.read", "tickets.write"] as const,
});

const TicketApi = api({
  name: "TicketApi",
  description: "Support ticket read API.",
  endpoints: [getTicket, listTickets],
  securityFilters: [
    // Both filters apply to getTicket (AND); listTickets only needs API key.
    securityFilter(ApiKeyAuth, { endpoints: [getTicket, listTickets] }),
    securityFilter(OidcAuth, {
      endpoints: [getTicket],
      scopes: ["tickets.read"],
      accessToken: { format: "jwt" },
    }),
  ],
});

const SupportBoundary = defineBoundary({
  name: "support",
  exportedApis: [TicketApi],
});

export default defineProgram(
  [
    defineModule({
      boundary: "support",
      name: "models",
      declarations: [TicketId, Priority, Ticket, TicketNotFound, TicketPage],
    }),
    defineModule({
      boundary: "support",
      name: "tickets",
      declarations: [],
      endpoints: [getTicket, listTickets],
      apis: [TicketApi],
    }),
  ],
  [SupportBoundary]
);
