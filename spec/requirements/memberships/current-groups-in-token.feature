Feature: memberships.current-groups-in-token

A person's token for a service they may use carries their internal
user ID, every tenancy group they belong to, and which one is their
default. Whether someone is an admin is set for each service, so an
admin of one is not an admin of another. An admin and a member of a
service both get the role CHAT in each of their tenancy groups;
signed in on the service's admin page, an admin gets every role it
declares there, and a member gets no more than CHAT. A change the
owner makes reaches a person's token the next time it is renewed, and
someone who may no longer use the service then gets no token. When
the membership service can't answer, the sign-in or renewal fails and
says to try again: it never goes through with older or guessed
tenancy groups. The service's script keeps working then, with its one
fixed tenancy group.

Example: what the token says
Given Ana is a member of the wishlist, in the tenancy group Home
When Ana signs in to the wishlist
Then the token carries Ana's internal user ID
And lists Home and nothing else, marked as the default

Scenario Outline: roles by service and by app
Given the wishlist declares the roles CHAT, SCRIPT and AUDITOR
And Ana is <what> of the wishlist and an admin of the recipes
When Ana signs in to the wishlist <where>
Then the token gives Ana <roles> in Home

Examples:
| what     | where                | roles                    |
| an admin | through the chat app | CHAT only                |
| an admin | on its admin page    | CHAT, SCRIPT and AUDITOR |
| a member | through the chat app | CHAT only                |
| a member | on its admin page    | CHAT only                |

Scenario Outline: a change reaches the next token
Given Ana is an admin of the wishlist, signed in on its admin page
When the owner <change>
And Ana's token is renewed
Then <outcome>

Examples:
| change                        | outcome                     |
| makes Ana a member            | the new token has CHAT only |
| takes Ana out of the wishlist | Ana gets no token           |
| removes Ana altogether        | Ana gets no token           |

Scenario Outline: the membership service can't answer
Given Ana got a token for the wishlist an hour ago
And the membership service <trouble>
When Ana <asks>
Then Ana gets no token, and is told to try again
And once it answers again, the same thing works

Examples:
| trouble                        | asks                  |
| is down                        | signs in              |
| is down                        | has the token renewed |
| takes too long to answer       | signs in              |
| answers with an internal error | has the token renewed |

Example: the script keeps working
Given the membership service is down
When the wishlist's script asks for a token with its credential
Then the token lists its one fixed tenancy group with the role SCRIPT
And the wishlist accepts it
