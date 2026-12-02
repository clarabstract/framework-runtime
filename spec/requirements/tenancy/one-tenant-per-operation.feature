Feature: tenancy.one-tenant-per-operation

An operation sees and changes only the rows of the tenant its
request is for, on every surface, however its SQL is written,
including SQL with no tenant condition at all. The one thing its
SQL must not do is set the tenant, user or roles itself: an
operation that ends with any of them changed is refused, and nothing
it wrote remains.

Background:
Given households A and B each have two items
And no handler's SQL mentions a tenant

Scenario Outline: reads stay inside the tenant
When a caller in household A lists items over <surface>
Then they get A's two items and none of B's

Examples:
| surface  |
| GraphQL  |
| MCP      |
| REST     |
| JSON-RPC |
| Connect  |

Example: another tenant's row can't be changed
When a caller in household A removes one of B's items by its ID
Then the result is not found
And B still has both items

Example: another tenant's ID can't be written into a row
When a handler for household A inserts a row carrying B's tenant
Then the insert fails
And nothing is written in either household

Example: no tenant set means no rows, not all rows
When SQL runs on the service's login with no tenant set
Then the statement fails
And no row from either household comes back

Example: SQL that switches the tenant is refused
When a handler for household A sets the tenant to B and adds an item
Then the call fails as an internal error
And neither household has a new item
