Feature: tenancy.privileged-login-refused

A service refuses to start when the database login it serves with
could see past or switch off the tenant wall: a superuser, a role
that bypasses row-level security, a role that owns a tenant table
or its schema, directly or through a role it belongs to, or a role
with a default tenant of its own, which would stand in for a
missing one. The same goes for a login that may empty a tenant
table, add a trigger to one or point a foreign key at one, or that
may read the server's files or run programs on it, that may create
anything in the database, temporary objects included, or that may
read the server's record of what other sessions are running. The
login must also be read-only by default, so that nothing it runs
outside a transaction the framework opened can write.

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
| a role that may add triggers to notes        |
| a role that may reference notes in a key     |
| the owner of the schema notes is in          |
| a member of pg_execute_server_program        |
| a role that may run pg_read_file             |
| a role that may run lo_import                |
| a role that is not read-only by default      |
| a role that may reference one column of notes |
| a role that may create in schema public      |
| a role that may create schemas               |
| a role that may create temporary objects     |
| a member of pg_monitor                       |
| a role that may become one that truncates notes |

Example: an ordinary login
Given the service's login only has table privileges on notes
And it is read-only by default
When the service starts
Then it starts
