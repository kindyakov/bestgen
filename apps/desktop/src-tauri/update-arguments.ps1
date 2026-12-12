param([Parameter(Mandatory)][string] $Directory)

# NSIS requires /D last, with the entire path unquoted even when it contains spaces.
'/S', '/UPDATE', '/NS', "/D=$Directory"
