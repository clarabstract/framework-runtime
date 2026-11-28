Feature: tenancy.unguarded-table-refused

Before a service serves anything, every table with a tenant column
is checked: row-level security enabled and forced, a restrictive
policy comparing the row's tenant with the transaction's for both
reads and writes, and the tenant in its primary key and in every
unique and foreign key. A
view over such a table must run with its caller's rights, and a
table with no tenant column must not reference one that has it.
Anything that fails stops the service, naming the table and the gap.

Example: a correctly walled table passes
Given a notes table with the tenant in every key
And row-level security enabled and forced
And a restrictive policy on the tenant and a permissive one
When the service starts
Then it starts

Scenario Outline: each gap stops the start
Given a notes table that is correct except that <gap>
When the service starts
Then it refuses to start, naming notes and <reported>

Examples:
| gap                                        | reported             |
| row-level security is not forced           | not forced           |
| row-level security is not enabled          | not enabled          |
| its only policies are permissive           | no tenant policy     |
| its restrictive policy is USING (true)     | no tenant policy     |
| its restrictive policy has WITH CHECK (true) | no write check     |
| its primary key is id alone                | primary key          |
| a unique key on title leaves out the tenant | unique key on title |
| its link to lists is on list_id alone      | foreign key list_id  |

Example: a view that skips the policy
Given a view over notes made without caller's rights
When the service starts
Then it refuses to start, naming the view

Example: a global table pointing into a tenant
Given a global currencies table with a foreign key to notes
When the service starts
Then it refuses to start, naming currencies
