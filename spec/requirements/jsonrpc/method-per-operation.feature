Feature: jsonrpc.method-per-operation

Each operation is a JSON-RPC 2.0 method named after it, taking its
arguments as named params and answering with the generated response
as its result. Unknown methods, params given by position and
malformed requests get the JSON-RPC spec's own error codes. A
notification runs and gets no reply.

Scenario Outline: requests the spec defines
When a caller with a valid token sends <request>
Then the caller gets <reply>

Examples:
| request                               | reply                  |
| a call to an operation, params by name | its result            |
| a call to a method that doesn't exist | error code -32601      |
| a call with params given by position  | error code -32602      |
| a body that isn't valid JSON          | error code -32700      |
| an object with no jsonrpc member      | error code -32600      |

Example: a notification
When a caller sends a call to an adding operation with no id
Then the item is added
And no reply comes back
