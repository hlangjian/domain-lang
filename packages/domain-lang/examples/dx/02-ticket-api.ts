import {
  api,
  apiKeySecurity,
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
  securityRequirement,
  typeAlias,
  withMetadata,
} from "domain-lang";

const TicketId = typeAlias("TicketId", scalar("uuid"), {
  description: "Support ticket identifier.",
});
const Priority = enumeration("Priority", ["Low", "Normal", "Urgent"]);

const Ticket = model(
  "Ticket",
  {
    id: withMetadata(TicketId, { description: "Primary key." }),
    title: withMetadata(scalar("string"), {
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

const getTicket = endpoint({
  name: "getTicket",
  summary: "Get one ticket",
  operationId: "support.getTicket",
  description: "Returns one ticket by its id.",
  tags: ["support"],
  method: "GET",
  path: "/tickets/{ticketId}",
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

const listTickets = endpoint({
  name: "listTickets",
  summary: "List tickets",
  operationId: "support.listTickets",
  tags: ["support"],
  security: [securityRequirement({ Oidc: ["tickets.read"] })],
  method: "GET",
  path: "/tickets",
  request: {
    query: {
      status: optional(Priority),
      limit: withMetadata(optional(scalar("int")), {
        constraints: { minimum: 1, maximum: 100 },
      }),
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

const TicketApi = api({
  name: "TicketApi",
  description: "Support ticket read API.",
  endpoints: [getTicket, listTickets],
  securitySchemes: [
    apiKeySecurity({
      name: "ApiKeyAuth",
      in: "header",
      parameterName: "X-API-Key",
      description: "A service API key.",
    }),
    openIdConnectSecurity({
      name: "Oidc",
      openIdConnectUrl: "https://accounts.example.com/.well-known/openid-configuration",
    }),
  ],
  security: [securityRequirement({ ApiKeyAuth: [] })],
});

export default defineProgram([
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
]);
