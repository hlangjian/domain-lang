grammar Domain

entry DomainFile:
    module=ModuleHeader?
    imports+=Import*
    declarations+=TopLevelDeclaration*;

ModuleHeader:
    description=DESCRIPTION?
    'module' name=QualifiedName;

Import:
    'import' '{' names+=ImportSpecifier (',' names+=ImportSpecifier)* '}' 'from' path=STRING
  | 'import' alias=ID 'from' path=STRING;

ImportSpecifier:
    importedName=ID ('as' alias=ID)?;

TopLevelDeclaration:
    TypeDecl | ServiceDecl | EndpointDecl | ApiDecl;

TypeDecl:
    ModelDecl | TypeAliasDecl | EnumDecl | UnionDecl | ErrorDecl | EventDecl;

TypeRef:
    (target=[TypeDecl:QualifiedName] | builtin=BUILTIN)
    ('<' args+=TypeRef (',' args+=TypeRef)* '>')?;

ModelDecl:
    description=DESCRIPTION?
    'model' name=ID '{' fields+=Field* '}';

Field:
    description=DESCRIPTION?
    name=ID ':' type=TypeRef;

TypeAliasDecl:
    description=DESCRIPTION?
    'type' name=ID '=' target=TypeRef;

EnumDecl:
    description=DESCRIPTION?
    'enum' name=ID '{' members+=EnumMember* '}';

EnumMember:
    description=DESCRIPTION?
    name=ID;

UnionDecl:
    description=DESCRIPTION?
    'union' name=ID '{' variants+=UnionVariant* '}';

UnionVariant:
    description=DESCRIPTION?
    name=ID ('(' payload=TypeRef ')')?;

ErrorDecl:
    description=DESCRIPTION?
    'error' name=ID '{' fields+=Field* '}';

EventDecl:
    description=DESCRIPTION?
    isPublic?='public'? 'event' name=ID '{' fields+=Field* '}';

ServiceDecl:
    description=DESCRIPTION?
    'service' name=ID '{' operations+=Operation* '}';

Operation:
    description=DESCRIPTION?
    name=ID '(' (params+=Parameter (',' params+=Parameter)*)? ')' ':' result=TypeRef
    ('errors' '{' (errors+=TypeRef (',' errors+=TypeRef)*)? '}')?;

Parameter:
    description=DESCRIPTION?
    name=ID ':' type=TypeRef;

HttpMethod returns string:
    'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS' | 'TRACE' | 'QUERY';

EndpointDecl:
    description=DESCRIPTION?
    'endpoint' name=ID '{'
        method=HttpMethod path=STRING
        request=RequestSpec
        'responses' '{' responses+=ResponseSpec+ '}'
    '}';

RequestSpec:
    'request' '{'
        (pathBlock=PathBlock)?
        (queryBlock=QueryBlock)?
        (headersBlock=RequestHeaders)?
        ('content-type' contentType=STRING)?
        ('body' body=TypeRef)?
    '}';

PathBlock:
    'path' '{' params+=PathParameter* '}';

PathParameter:
    name=ID ':' type=TypeRef;

QueryBlock:
    'query' '{' params+=QueryParameter* '}';

QueryParameter:
    name=ID optional?='?'? ':' type=TypeRef;

RequestHeaders:
    'headers' '{' headers+=HeaderField* '}';

HeaderField:
    description=DESCRIPTION? name=HeaderName optional?='?'? ':' type=TypeRef;

HeaderName returns string:
    STRING | ID;

ResponseSpec:
    description=DESCRIPTION?
    name=ID '{'
    ('content-type' contentType=STRING)?
    'status-code' statusCode=INT
    (headersBlock=ResponseHeaders)?
    ('body' body=TypeRef)?
    '}';

ResponseHeaders:
    'headers' '{' headers+=HeaderField* '}';

ApiDecl:
    description=DESCRIPTION?
    'api' name=ID '{'
    ('endpoints' '{'
        (endpoints+=[EndpointDecl:QualifiedName] (',' endpoints+=[EndpointDecl:QualifiedName])*)?
    '}')
    '}';

QualifiedName returns string:
    ID ('.' ID)*;

hidden terminal WS: /[ \t\r\n]+/;
terminal DESCRIPTION: /@description/;
terminal BUILTIN: /(?:bool|string|bytes|int|long|decimal|uuid|date|time|datetime|instant|duration|void|list|map|optional)(?![_a-zA-Z0-9])/;
terminal ID: /[_a-zA-Z][\w_]*/;
terminal INT: /[0-9]+/;
terminal STRING: /'[^'\r\n]*'|"[^"\r\n]*"/;
