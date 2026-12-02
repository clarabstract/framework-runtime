Feature: auth.valid-token

Every operation on every surface needs a valid bearer token in the
Authorization header: signed with a published key of the issuer it
names, which is on the service's trusted list exactly as written,
for the service's audience, already valid and not expired. A token
with no expiry, or one more than a day ahead, is not valid. Anything
else is refused as unauthenticated before the handler runs, and
neither a cookie nor a query string carries a token. Only the login
discovery document is served without one: every other request,
whether or not it names an operation, is refused alike. Keys are
fetched only from issuers on the list, each from its own address and
no other, over https. A service started in development or test mode
may also fetch them over plain http from its own machine, and only
such a service can list the local development issuer, which itself
starts in no other mode. A service started in any other mode, or
told none, is in production. A key the service doesn't know makes it
fetch that issuer's keys again at most once every 30 seconds; a
token naming an unknown key before it may fetch again fails as an
internal error, since the key may be new, and it fetches them afresh
at least every 10 minutes, so a key the issuer withdraws stops
working. While an issuer can't be reached, the keys last fetched
from it keep working for up to an hour; a token whose key can't be
fetched then fails as an internal error, not as unauthenticated. The
local development issuer signs with a key made when it starts.

Scenario Outline: bad tokens are refused
When a caller calls an operation over GraphQL with <token>
Then the call is refused as unauthenticated
And the operation never runs

Examples:
| token                                                 |
| no Authorization header                               |
| a token from an issuer that isn't on the list         |
| a token for another service's audience                |
| a token with no audience                              |
| a token that expired a minute ago                     |
| a token that becomes valid in an hour                 |
| a token with no expiry                                |
| a token that expires in 25 hours                      |
| a token whose expiry is given in milliseconds         |
| a token whose alg is none                             |
| a token signed HS256 with the issuer's public key     |
| a token whose signature was altered                   |
| a token signed with a key carried in its own header   |
| a Bearer value that isn't a token at all              |
| Basic credentials                                     |
| a valid token sent only as a cookie                   |
| a valid token sent only in the query string           |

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

Scenario Outline: nothing else is answered without a token
When a caller with no token sends <request>
Then the call is refused as unauthenticated

Examples:
| request                                         |
| a GET for the OpenAPI document                  |
| a browser's GET for the GraphQL endpoint's page |
| a GET to a REST route that names no operation   |
| a call to a Connect method that doesn't exist   |
| a CORS preflight for the GraphQL endpoint       |

Example: two issuers during a provider switch
Given the trusted list holds issuers X and Y
When callers present valid tokens from X and from Y
Then both calls run

Example: a listed issuer can't sign for another
Given the trusted list holds issuers X and Y
When a caller presents a token naming Y, signed with X's key
Then the call is refused as unauthenticated

Example: an audience list that includes the service
Given a token whose audience lists this service and another
When the caller calls an operation
Then the call runs

Scenario Outline: only the listed issuers, exactly as written
Given the trusted list holds only https://id.example/
When a caller presents a token naming the issuer <issuer>
Then the call is refused as unauthenticated
And the service made no request to that issuer

Examples:
| issuer                        |
| https://other.example/        |
| https://id.example.evil.test/ |
| https://evilid.example/       |
| http://id.example/            |
| the local development issuer  |

Example: the issuer rotates its key
Given the service fetched the issuer's keys a minute ago
And the issuer has since started signing with a newly published key
When a caller presents a token signed with the new key
Then the call runs

Example: made-up keys don't force fetches
Given the service has fetched the issuer's keys
When a caller sends 100 tokens in 10 seconds
And each names a key the issuer never published
Then no call runs
And the service fetched the issuer's keys at most once more

Example: a made-up key can't lock out a new one
Given the service has fetched the issuer's keys
And a caller has just sent a token naming a made-up key
And the issuer then starts signing with a newly published key
When a caller presents a token signed with the new key at once
Then the call fails as an internal error, not as unauthenticated
And the same token runs 30 seconds later

Example: keys come from the issuer's own address
Given a trusted list giving https://id.example/ as an issuer
And https://keys.other.example/ as where its keys are
When the service starts
Then it refuses to start

Example: a withdrawn key stops working
Given the service has fetched the issuer's keys
And the issuer then withdraws one of them
When a caller presents a token signed with it 11 minutes later
Then the call is refused as unauthenticated

Scenario Outline: the issuer can't be reached
Given the issuer has been unreachable for <time>
When a caller presents a token signed with <key>
Then the call <outcome>

Examples:
| time       | key                      | outcome                    |
| 20 minutes | a key fetched earlier    | runs                       |
| 20 minutes | a key published since    | fails as an internal error |
| 61 minutes | a key fetched earlier    | fails as an internal error |

Scenario Outline: development allowances need a named mode
Given a trusted list holding <issuer>
When the service starts in <mode>
Then it <outcome>

Examples:
| issuer                       | mode        | outcome          |
| http://127.0.0.1:4400/       | development | starts           |
| http://127.0.0.1:4400/       | test        | starts           |
| http://127.0.0.1:4400/       | production  | refuses to start |
| http://127.0.0.1:4400/       | no mode     | refuses to start |
| http://127.0.0.1:4400/       | Production  | refuses to start |
| http://127.0.0.1:4400/       | staging     | refuses to start |
| http://id.example/           | development | refuses to start |
| http://127.0.0.1.evil.test/  | development | refuses to start |
| the local development issuer | development | starts           |
| the local development issuer | no mode     | refuses to start |
| the local development issuer | staging     | refuses to start |

Scenario Outline: the development issuer starts only when asked for
When the local development issuer is started in <mode>
Then it <outcome>

Examples:
| mode        | outcome          |
| development | starts           |
| test        | starts           |
| production  | refuses to start |
| no mode     | refuses to start |
| prod        | refuses to start |

Example: the development issuer has no fixed key
When the local development issuer is started twice
Then the two publish different keys
