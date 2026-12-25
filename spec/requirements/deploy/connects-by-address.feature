Feature: deploy.connects-by-address

A person connects an MCP client the owner has named for a service by
giving the client the service's MCP address and nothing else. The
client finds where to sign in from the service, the person signs in
and agrees to the client, and it is connected. Nobody copies a
client ID or a secret into the client. Only the owner names clients,
each by the address where it publishes its own description, as a
client ID metadata document. On a service that takes its tenancy
groups from the membership service, everyone let into that service
can connect the clients named for it, and each of them agrees for
themself. Connecting this way changes nothing about who may use the
service or what they may do: the person gets what they would through
the owner's app, and someone the service doesn't let in still gets
nothing. A client nobody named can't connect this way: not by
registering itself, and not by showing a description of its own.
What counts is the description as the setup showed it to the owner
when it first registered the client: a later change to it, such as a
new place to send the person back to, has no effect until the owner
accepts it, and then everyone who had agreed to the client is asked
again. The membership service itself takes no client this way.

Rule: any service but the membership service
Background:
Given a service that is online
And a client the owner named for it by the address of its description

Example: the address is all the client is given
Given the client was given the service's MCP address and no more
When the owner connects it, signs in and agrees to it
Then the service accepts the client's calls
And nobody typed a client ID or a secret into the client

Example: the owner gets what the owner's app gives
When the owner connects through the named client
Then the service accepts the token with the CHAT role
And the token has no role or scope the owner's app doesn't give

Example: no agreement, no connection
When the owner signs in through the named client
But doesn't agree to it
Then the client gets no token the service accepts

Scenario Outline: a client nobody named
When a client <tries>
Then it gets no token the service accepts

Examples:
| tries                                                               |
| registers itself and asks to sign someone in                        |
| shows a description at an address the owner didn't name             |
| shows another description from the same site as the named client's  |
| gives the named client's address but a return place it doesn't list |

Example: a client named for another service
Given the owner named a second client for another service only
When the owner connects that client to this service and signs in
Then it gets no token this service accepts

Example: a description that changes after it was named
Given the client's description now lists a new return place
And the owner hasn't accepted the change
When someone signs in through the client towards the new place
Then nobody is sent there
And the client still connects by the return place first shown

Example: the owner accepts a change
Given the owner connected through the client and agreed to it
And the client's description now lists a new return place
And the owner has accepted the change
When the owner connects through the client towards the new place
Then the owner is asked to agree to the client again
And after agreeing, the service accepts the client's calls

Example: a client the owner stops naming
Given the owner connected through the named client
And the owner no longer names it
When the setup has run again
Then the client can't renew what it held
And a new sign-in through it gets no token the service accepts

Example: a pasted client ID still works
When the owner connects a client with the owner's app's client ID
Then the service accepts the token with the CHAT role

Rule: a service with the stub
Background:
Given a service with the stub that is online
And a client the owner named for it by the address of its description

Scenario Outline: who is let in doesn't change
When someone connects through the named client
And they sign in with <login>
Then <outcome>

Examples:
| login                                          | outcome                               |
| the owner's Google account                     | the service accepts their token       |
| another Google account                         | they get no token the service accepts |
| a password account made with the owner's email | they get no token the service accepts |

Rule: a service that takes its groups from the membership service
Background:
Given a client the owner named for the service by address
And the owner made Ana an admin and Ben a member of the service
And let Cleo into another service only

Scenario Outline: everyone let in connects, and agrees for themself
When <who> connects the named client, signs in and <agrees>
Then <outcome>

Examples:
| who  | agrees           | outcome                                     |
| Ana  | agrees to it     | the service accepts the CHAT role, no other |
| Ben  | agrees to it     | the service accepts the CHAT role           |
| Ben  | doesn't agree    | the client gets no token                    |
| Cleo | agrees to it     | the client gets no token                    |

Example: one person's agreement isn't another's
Given Ana connected the named client and agreed to it
When Ben connects it and signs in for the first time
Then Ben is asked to agree before the client gets a token

Example: an accepted change asks everyone again
Given Ana and Ben connected the named client and agreed to it
And its description changed and the owner accepted the change
When Ben next signs in through the client
Then Ben is asked to agree again before the client gets a token

Rule: the membership service itself
Example: no client by address
When the owner names a client for the membership service by address
Then the setup refuses, and says that service can't take one
And no client connects to the membership service by its address alone
