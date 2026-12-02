Feature: auth.refused-before-body

Someone without a valid token can't reach a service's request
parsers or make it do meaningful work. Nothing they send beyond a
request's headers is parsed or kept, on any surface, and they are
refused without the service waiting for, or asking for, the rest.
The same holds for a token that carries no user or lists no tenant.

Scenario Outline: a held-open body
Given a client that sends its headers with <token>
And then keeps the body open without sending it
When it calls <surface>
Then it gets the surface's refusal while the body is still unsent

Examples:
| surface  | token                               |
| GraphQL  | no token                            |
| MCP      | no token                            |
| REST     | no token                            |
| JSON-RPC | no token                            |
| Connect  | no token                            |
| Connect  | a token that expired a minute ago   |
| MCP      | a token whose signature was altered |
| REST     | a signed token with no user claim   |
| GraphQL  | a signed token listing no household |

Scenario Outline: a broken request with no token
When a caller with no token sends <surface> <request>
Then the call is refused as unauthenticated

Examples:
| surface  | request                                |
| JSON-RPC | a body that isn't valid JSON           |
| MCP      | a body that isn't valid JSON           |
| REST     | a query of ?__proto__[admin]=true      |
| REST     | a query of 1,001 distinct keys         |
| Connect  | a GET with an invalid message          |
| GraphQL  | a GET with query text that can't parse |

Scenario Outline: over HTTP/1.1 the refusal ends the connection
Given a client with no token that states a 100 MiB body
When it starts sending the body to <surface>
Then the service closes the connection within a second
And no operation runs

Examples:
| surface |
| GraphQL |
| MCP     |
| Connect |

Example: a refused body isn't taken
Given a client with no token that states a 100 MiB body
When it sends the body to REST as fast as the service takes it
Then the service has taken no more than 1 MiB when it closes

Example: requests queued behind a refusal
Given a client with no token
When it sends 10,000 GraphQL requests on one connection at once
Then it gets no more than one answer, the unauthenticated one
And the service closes the connection within a second
And no operation runs

Example: over HTTP/2 the refusal ends only its call
Given a client with no token that states a 100 MiB body
When it starts sending the body to GraphQL over HTTP/2
Then it gets the unauthenticated answer and that call is ended
And a second call on the same connection is still answered
And no operation runs

Scenario Outline: asking before sending
Given a client that sends Expect: 100-continue with <token>
And waits to be told before it sends its body
When it calls <surface>
Then it gets <answer>

Examples:
| surface  | token            | answer                          |
| GraphQL  | no token         | the refusal and no 100 Continue |
| REST     | an expired token | the refusal and no 100 Continue |
| JSON-RPC | no token         | the refusal and no 100 Continue |
| REST     | a valid token    | 100 Continue, and the call runs |
