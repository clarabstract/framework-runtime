Feature: tenancy.privileged-login-refused

A service doesn't start with a database login the tenant wall
doesn't hold, such as one that owns the tables or is exempt from
row-level security. Every operation would then see every tenant's
rows, and nothing would show it. The refusal says which login and
why.

Scenario Outline: privileged logins
Given the service's login is <login>
When the service starts
Then it refuses to start, saying why

Examples:
| login                                        |
| a superuser                                  |
| a role with BYPASSRLS                        |
| the owner of the notes table                 |
| a member of the role that owns notes         |
| a role whose settings give it a default tenant |
| a role that may truncate notes               |

Example: an ordinary login
Given the service's login only has table privileges on notes
When the service starts
Then it starts
