Feature: rest.parameter-conversion

Query-string and form parameters are converted by the types of the
operation's arguments: Int and Float to numbers, Boolean from true,
false, 1 and 0, enums by their exact value, lists from repeated keys
or [], and input objects from bracket paths one level deep. A
missing parameter means not given. An empty one is an empty string
for a String and bad input for anything else. A JSON body is taken
as it is, explicit nulls included.

Scenario Outline: conversions
When a caller sends <query> to a query route
Then the operation gets <given>

Examples:
| query                          | given                          |
| ?first=10                      | first as 10                    |
| ?first=ten                     | nothing: bad input             |
| ?first=1.5                     | nothing: bad input             |
| ?read=1                        | read as true                   |
| ?read=yes                      | nothing: bad input             |
| ?status=NEW                    | status as NEW                  |
| ?status=new                    | nothing: bad input             |
| ?tags=a&tags=b                 | tags as a and b                |
| ?tags[]=a&tags[]=b             | tags as a and b                |
| ?tags=a                        | tags as a one-item list        |
| ?filter[after]=2026-11-01      | filter with after set          |
| ?filter[range][from]=1         | nothing: bad input             |
| ?title=                        | title as an empty string       |
| ?first=                        | nothing: bad input             |
| no parameters                  | no arguments                   |

Example: an explicit null
When a caller posts a JSON body with tag set to null
Then the operation gets tag as null
