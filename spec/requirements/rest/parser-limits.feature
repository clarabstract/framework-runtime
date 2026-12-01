Feature: rest.parser-limits

The parameter parser can't be used to reach object prototypes or to
exhaust the server. Keys named __proto__, constructor or prototype
are refused, and the nesting depth, the number of keys and the
length of any list are capped. Anything over a cap is refused as
bad input before the operation runs.

Scenario Outline: refused
When a caller sends <query> to a query route
Then the call is refused as bad input
And no object in the process has gained an admin property

Examples:
| query                                |
| ?__proto__[admin]=true               |
| ?filter[__proto__][admin]=true       |
| ?filter[constructor][prototype]=1    |
| 1,001 distinct keys                  |
| a list of 1,001 values               |

Example: deep JSON
When a caller posts a JSON body nested 65 levels deep
Then the call is refused as bad input
