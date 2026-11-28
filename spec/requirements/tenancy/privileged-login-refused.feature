Feature: tenancy.privileged-login-refused

A service refuses to start when the database login it serves with
could see past or switch off the tenant wall: a superuser, a role
that bypasses row-level security, a role that owns a tenant table,
directly or through a role it belongs to, or a role with a default
tenant of its own, which would stand in for a missing one.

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

Example: an ordinary login
Given the service's login only has table privileges on notes
When the service starts
Then it starts
