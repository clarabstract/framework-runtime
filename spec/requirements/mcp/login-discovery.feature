Feature: mcp.login-discovery

An MCP client can find out how to log in. The protected-resource
metadata is served without a token. It names the MCP endpoint as
the resource, at the public address the service's settings give
whatever the request's host or forwarded headers say, the trusted
issuers as its authorization servers, and the service's read and
write scopes. That resource is the service's audience, so a token
issued for it is valid. A call without a valid token gets a 401
whose challenge points at that metadata. A call whose token lacks
the scope its tool needs gets a 403 insufficient_scope challenge
naming the scope and pointing at the metadata.

Background:
Given a service set up with the MCP address https://notes.example/mcp

Example: the metadata
When a client with no token fetches the protected-resource metadata
Then it gets the MCP endpoint's URL as the resource
And the trusted issuers as authorization servers
And the service's read and write scopes as the scopes supported

Scenario Outline: the address comes from the settings
When a client fetches the metadata, sending <header>
Then it gets https://notes.example/mcp as the resource

Examples:
| header                         |
| Host: evil.example             |
| X-Forwarded-Host: evil.example |
| X-Forwarded-Proto: http        |

Scenario Outline: no valid token
When a caller with <token> calls an operation over MCP
Then the caller gets 401
And the challenge's resource_metadata points at the metadata

Examples:
| token                             |
| no token                          |
| a token that expired a minute ago |

Example: a token for the resource the metadata names
Given a token issued for the resource the metadata names
When the client calls a tool
Then the call runs

Example: a missing scope
Given a token that grants only the read scope
When the client calls a tool that writes
Then the caller gets 403 with an insufficient_scope challenge
And the challenge names the write scope
And its resource_metadata points at the metadata
