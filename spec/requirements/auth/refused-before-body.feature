Feature: auth.refused-before-body

A request without a valid token is refused before any of its body
is read, on every surface, so the request parsers only ever see
callers who hold a valid token.

Scenario Outline: a held-open body
Given a client that sends its headers with no token
And then keeps the body open without sending it
When it calls <surface>
Then it gets the surface's unauthenticated answer at once

Examples:
| surface  |
| GraphQL  |
| MCP      |
| REST     |
| JSON-RPC |
| Connect  |

Example: a broken body with no token
When a client with no token sends a body that isn't valid JSON
Then it is refused as unauthenticated, not as bad input
