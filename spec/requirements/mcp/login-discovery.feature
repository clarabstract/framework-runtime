Feature: mcp.login-discovery

An MCP client can find out how to log in. The protected-resource
metadata is served without a token and names the MCP endpoint as
the resource and the trusted issuers as its authorization servers.
A call without a valid token gets a 401 whose challenge points at
that metadata. A call whose token lacks the scope its tool needs
gets a 403 insufficient_scope challenge naming the scope.

Example: the metadata
When a client with no token fetches the protected-resource metadata
Then it gets the MCP endpoint's URL as the resource
And the trusted issuers as authorization servers

Example: no token
When a caller with no token calls an operation over MCP
Then the caller gets 401
And the challenge's resource_metadata points at the metadata

Example: a missing scope
Given a token that grants only the read scope
When the client calls a tool that writes
Then the caller gets 403 with an insufficient_scope challenge
And the challenge names the write scope
