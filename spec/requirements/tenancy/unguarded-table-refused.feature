Feature: tenancy.unguarded-table-refused

A table that holds tenants' rows isn't served unless the wall is
really on it. A service author's slip, such as a policy that was
never forced, a key that leaves out the tenant, or a view or copy
that sidesteps the policy, stops the service before it serves
anything, naming the table and the slip, where it would otherwise
quietly show one household another's rows.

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
| its tenant column is text                  | tenant column type   |
| its policy compares with a look-alike =    | policy depends on    |

Example: a view that skips the policy
Given a view over notes made without caller's rights
When the service starts
Then it refuses to start, naming the view

Example: a global table pointing into a tenant
Given a global currencies table with a foreign key to notes
When the service starts
Then it refuses to start, naming currencies

Example: a partition in a schema nobody listed
Given notes is partitioned, with one partition in schema archive
And that partition's row-level security is not forced
When the service starts, told to check only schema public
Then it refuses to start, naming the partition and not forced

Example: a parent table with no tenant column
Given a table base_notes with no tenant column that notes inherits
When the service starts
Then it refuses to start, naming base_notes

Scenario Outline: ways round the wall
Given a correctly walled notes table
And <extra>
When the service starts
Then it refuses to start, naming <named>

Examples:
| extra                                           | named        |
| a foreign table far_notes with a tenant column  | far_notes    |
| a user mapping to another server                | the mapping  |
| a definer-rights function owned by a superuser  | the function |
| a definer-rights function owned by notes' owner | the function |
| a rule on a superuser's table that reads notes  | the rule     |
| a definer-rights function owned by a truncator | the function |
| a materialized view the login may read          | the view     |

Example: an ordinary function is fine
Given a correctly walled notes table
And a function that runs with its caller's rights and reads notes
When the service starts
Then it starts
