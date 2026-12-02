Feature: auth.refused-before-body

A request without a valid token is refused before any of its body
or query string is parsed, on every surface, so the request parsers
only ever see callers who hold a valid token. The same holds for a
token that carries no user or lists no tenant. None of a refused
request's body is ever parsed or kept. So that the refusal reaches
a caller who is already sending, the service may throw away what
arrives of the body, for no more than a second and no more than
1 MiB, and then ends the request. A caller that asks before sending
its body is told to go on only once its token has been checked.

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

Scenario Outline: the refusal ends the connection
Given a client with no token that states a 100 MiB body
When it starts sending the body to <surface>
Then it gets the surface's unauthenticated answer
And the service closes the connection within a second

Examples:
| surface |
| GraphQL |
| MCP     |
| Connect |

Example: a refused body is thrown away, up to a limit
Given a client with no token that states a 100 MiB body
When it sends the body to REST as fast as the service takes it
Then the service has taken no more than 1 MiB when it closes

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
