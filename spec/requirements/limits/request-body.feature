Feature: limits.request-body

A caller can't exhaust a service's memory, or tie it up, with a
request body. What a surface will hold or parse of one is bounded,
whether or not the request says how long it is, and a body that
stops arriving doesn't keep its request open for long. The service's
settings give both bounds, and the defaults suit a small service. A
caller who goes over is refused; the connection may close before
they can read why.

Background:
Given a service with a body limit of 1 MiB
And a caller with a valid token

Scenario Outline: too large
When the caller sends 1 MiB plus one byte to <surface>
Then the caller gets <answer> or a closed connection
And the operation never runs

Examples:
| surface  | answer             |
| GraphQL  | 413                |
| MCP      | 413                |
| REST     | 413                |
| JSON-RPC | 413                |
| Connect  | resource_exhausted |

Example: exactly at the limit
When the caller sends a valid 1 MiB body to REST
Then the operation runs

Scenario Outline: no stated length
When the caller streams 2 MiB to <surface> with no Content-Length
Then the caller gets <answer> or a closed connection
And the operation never runs

Examples:
| surface  | answer             |
| GraphQL  | 413                |
| MCP      | 413                |
| REST     | 413                |
| JSON-RPC | 413                |
| Connect  | resource_exhausted |

Example: a body that stops arriving
Given a service with a request timeout of 2 seconds
When the caller sends half of a body and then nothing
Then the service drops the connection within 3 seconds
And the operation never runs

Example: no uploads on GraphQL
When the caller sends a multipart request to GraphQL
Then it is refused and no operation runs
