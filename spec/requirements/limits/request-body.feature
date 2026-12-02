Feature: limits.request-body

Every surface refuses a request body over the service's limit,
which defaults to well below the libraries' own defaults, without
parsing it, and answers in its own form for a body that is too
large. The limit holds whether or not the request states its
length. A request whose body hasn't fully arrived within the
service's time limit, 30 seconds by default, is dropped. GraphQL
refuses multipart uploads.

Background:
Given a service with a body limit of 1 MiB
And a caller with a valid token

Scenario Outline: too large
When the caller sends 1 MiB plus one byte to <surface>
Then the caller gets <answer>
And the operation never runs

Examples:
| surface  | answer            |
| GraphQL  | 413               |
| MCP      | 413               |
| REST     | 413               |
| JSON-RPC | 413               |
| Connect  | resource_exhausted |

Example: exactly at the limit
When the caller sends a valid 1 MiB body to REST
Then the operation runs

Scenario Outline: no stated length
When the caller streams 2 MiB to <surface> with no Content-Length
Then the caller gets <answer> once the body passes 1 MiB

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
