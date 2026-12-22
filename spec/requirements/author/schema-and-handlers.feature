Feature: author.schema-and-handlers

A service author writes only a GraphQL schema, entity specs, one
handler per operation, the SQL migrations for the service's own
tables, and the few lines that put these together and start the
service. Migrations name no login and leave out the runtime's tables.
Code generated from the schema is passed on as it was generated. The
service serves every operation on GraphQL, MCP, REST, JSON-RPC and
Connect, less any surface the service turns off. A service whose
operations and handlers don't match one to one refuses to start and
names every mismatch.

Example: every operation on every surface
Given a schema with one query and two mutations
And a handler for each of the three
When the service starts
Then each of the three can be called on all five surfaces

Example: a surface turned off
Given a service that turns MCP off
When the service starts
Then its operations can be called on the other four surfaces
And a request to MCP is answered as not found

Scenario Outline: mismatches stop the start
Given a schema with the operations <operations>
And handlers for <handlers>
When the service starts
Then it refuses to start, naming <named>

Examples:
| operations    | handlers           | named           |
| list, add     | list               | add             |
| list          | list, archive      | archive         |
| list, add     | lists, add         | list and lists  |
