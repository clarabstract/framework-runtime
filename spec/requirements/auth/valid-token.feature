Feature: auth.valid-token

Every operation on every surface needs a valid bearer token in the
Authorization header: signed with a published key of an issuer on
the service's trusted list, for the service's audience, and not
expired. Anything else is refused as unauthenticated before the
handler runs, and a cookie never counts as a token. Only the login
discovery document is served without one.

Scenario Outline: bad tokens are refused
When a caller calls an operation over GraphQL with <token>
Then the call is refused as unauthenticated
And the operation's handler never runs

Examples:
| token                                                 |
| no Authorization header                               |
| a token from an issuer that isn't on the list         |
| a token for another service's audience                |
| a token that expired a minute ago                     |
| a token whose alg is none                             |
| a token signed HS256 with the issuer's public key     |
| a token whose signature was altered                   |
| a valid token sent only as a cookie                   |

Scenario Outline: every surface checks
When a caller with no token calls an operation over <surface>
Then the call is refused as unauthenticated

Examples:
| surface  |
| GraphQL  |
| MCP      |
| REST     |
| JSON-RPC |
| Connect  |

Example: two issuers during a provider switch
Given the trusted list holds issuers X and Y
When callers present valid tokens from X and from Y
Then both calls run

Example: the issuer rotates its key
Given the issuer starts signing with a key it has just published
When a caller presents a token signed with the new key
Then the call runs
