Feature: mcp.tool-per-operation

Each operation is one MCP tool, named after the operation and
described by its description in the schema. Its input schema
accepts exactly the operation's arguments, written out in full with
no references. Its hints say whether it only reads, destroys or can
be repeated safely. The server's instructions are the schema's own
description. Calling a tool runs its operation and returns the
generated response.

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
Then the call is a tool error for bad input
And the operation never runs

Example: names, descriptions, instructions
When a client connects and lists the tools
Then each tool has its operation's name and description
And the server's instructions are the schema's description
