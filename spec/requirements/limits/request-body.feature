Feature: limits.request-body

Every surface refuses a request body over the service's limit,
which defaults to well below the libraries' own defaults, without
parsing it, and answers in its own form for a body that is too
large. The limit holds whether or not the request states its
length. GraphQL refuses multipart uploads.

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

Example: no stated length
When the caller streams 2 MiB to REST with no Content-Length
Then it gets 413 once the body passes 1 MiB

Example: no uploads on GraphQL
When the caller sends a multipart request to GraphQL
Then it is refused and no operation runs
