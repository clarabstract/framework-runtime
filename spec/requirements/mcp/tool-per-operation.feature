Feature: mcp.tool-per-operation

Each operation is one MCP tool, named after the operation and
described by its description in the schema. Its input schema
accepts exactly the operation's arguments, written out in full with
no references, with one exception: for a caller whose token lists
more than one tenant, every tool also takes an optional tenant
argument, one of those tenants, which picks the tenant the call
runs in. Listing the tools runs nothing, so such a caller can do it
without naming a tenant, even when their token marks no default. A
call that names one tenant in that argument and another
in its Tenant-Id header is refused as bad input. A tool's hints say
whether it only reads, destroys or can be repeated safely. The
server's instructions are the schema's own description. Calling a
tool runs its operation and returns the generated response.

Scenario Outline: hints from the effect
Given an operation that is <effect>
When a client lists the tools
Then its tool's hints are <read-only>, <destructive>, <idempotent>

Examples:
| effect                | read-only | destructive | idempotent |
| a query               | true      | false       | true       |
| a write               | false     | false       | false      |
| an idempotent write   | false     | false       | true       |
| destructive           | false     | true        | false      |

Example: the input schema
Given an operation taking a required title, an optional tag list
And a filter input whose range input holds from and to
When a client lists the tools
Then the tool's input schema requires title and not tags
And it spells out filter and range in place, with no $ref

Example: arguments the operation doesn't take
When a client calls a tool with an argument it doesn't declare
Then the call is refused as bad input
And the operation never runs

Example: names, descriptions, instructions
When a client lists the tools
Then each tool has its operation's name and description
And the server's instructions are the schema's description

Example: one tenant, no tenant argument
Given a client whose token lists household H only
When the client lists the tools
Then no tool's input has a tenant argument

Example: several tenants, an optional tenant argument
Given a client whose token lists households H and G
When the client lists the tools
Then each tool's input has an optional tenant, H or G

Rule:
Background:
Given a token listing households H and G, with H as the default
And households H and G each have one item

Example: naming a tenant
When the client calls the list tool with tenant G
Then it gets G's item only

Example: naming none
When the client calls the list tool with no tenant
Then it gets H's item only

Example: a tenant the token doesn't list
When the client calls the list tool with tenant K
Then the caller gets a tool error saying it is not allowed
And the operation never runs

Example: roles come from the named tenant
Given the token gives H the SCRIPT role and G the CHAT role
When the client calls a tool allowed only to SCRIPT, with tenant G
Then the caller gets a tool error saying it is not allowed
And the operation never runs

Example: the argument and the header disagree
When the client calls the list tool with tenant G and header H
Then the call is refused as bad input
And the operation never runs

Example: the argument and the header agree
When the client calls the list tool with tenant G and header G
Then it gets G's item only

Rule:
Background:
Given a token listing households H and G and marking no default
And households H and G each have one item

Example: no default, a tenant named
When the client calls the list tool with tenant G
Then it gets G's item only

Example: no default, the tools can still be listed
When the client lists the tools
Then each tool's input has an optional tenant, H or G

Example: no default, none named
When the client calls the list tool with no tenant
Then the call is refused as bad input
