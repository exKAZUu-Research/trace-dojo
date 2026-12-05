// code-gauge-allow-file duplicateLines -- Each script runs alone with `dotnet run`, so it cannot share the assembly loading with the other.
// Lists the public members of .NET types, for DOTNET_MEMBERS in src/csharp/library/dotnetNames.ts: one entry per type
// that the grader's library declares, so that a member .NET has but the library lacks is reported as unavailable. Run
// with the .NET SDK the interpreter follows, passing a file of the library's declared types' metadata names:
//   dotnet run scripts/csharpData/listDotnetMembers.cs -- declared-types.txt
// With `--overloads` after the file, it lists instead each constructor's and method's overloads by their parameter
// types, for DOTNET_OVERLOADS in src/csharp/library/dotnetOverloads.ts.
using System.Reflection;

var directory = Path.GetDirectoryName(typeof(object).Assembly.Location)!;
var types = new Dictionary<string, Type>(StringComparer.Ordinal);
foreach (var file in Directory.GetFiles(directory, "*.dll"))
{
    Type[] exported;
    try
    {
        var assembly =
            Path.GetFileName(file) == "System.Private.CoreLib.dll" ? typeof(object).Assembly : Assembly.LoadFrom(file);
        exported = assembly.GetExportedTypes();
    }
    catch (Exception error) when (error is BadImageFormatException or FileLoadException or ReflectionTypeLoadException)
    {
        // Native libraries and facades that fail to load export no types of their own.
        continue;
    }
    foreach (var type in exported)
        if (type.FullName is { } name) types.TryAdd(name, type);
}
const BindingFlags flags = BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static | BindingFlags.FlattenHierarchy;
var listsOverloads = args.Length > 1 && args[1] == "--overloads";
var names = File.ReadAllLines(args[0]).Where((line) => line.Length > 0).Order(StringComparer.Ordinal);
foreach (var name in names)
{
    // A type of the library's own, such as Turtle, has no .NET members to list.
    if (!types.TryGetValue(name, out var type)) continue;
    if (listsOverloads)
    {
        // Each overload as `required:types`, with `+` after the count when a params array ends the types. A span's
        // element is listed with `~`; overloads taking a function pointer or another ref struct (`!`) are left out,
        // as the grader declares no such overload of a library method to tell apart.
        var overloads = type.GetMembers(flags)
            .OfType<MethodBase>()
            .Where((method) => method is ConstructorInfo || !method.IsSpecialName)
            .Select((method) => (method, text: OverloadText(method)))
            .Where((overload) => !overload.text.Contains('!'))
            .GroupBy((overload) => overload.method is ConstructorInfo ? ".ctor" : overload.method.Name)
            .OrderBy((group) => group.Key, StringComparer.Ordinal)
            .Select((group) => $"{group.Key}={string.Join(",", group.Select((overload) => overload.text).Distinct())}");
        Console.WriteLine($"  '{name}': '{string.Join(";", overloads)}',");
        continue;
    }
    var members = type.GetMembers(flags)
        .Where((member) => member is not ConstructorInfo)
        .Where((member) => member is not MethodInfo { IsSpecialName: true } method || method.Name.StartsWith("op_"))
        .Select((member) => member.Name)
        .Distinct()
        .Order(StringComparer.Ordinal);
    Console.WriteLine($"  '{name}': '{string.Join(",", members)}',");
}

static string OverloadText(MethodBase method)
{
    var parameters = method.GetParameters();
    var required = parameters.Count((parameter) => !parameter.IsOptional && !parameter.IsDefined(typeof(ParamArrayAttribute)));
    var takesMore = parameters.Length > 0 && parameters[^1].IsDefined(typeof(ParamArrayAttribute));
    var types = string.Join("|", parameters.Select(ParameterText));
    return $"{required}{(takesMore ? "+" : "")}:{types}";
}

// A parameter's type, with `&` before that of a `ref` parameter and `^` before that of an `out` one, which take only an
// argument passed so; an `in` parameter takes an argument passed by value too.
static string ParameterText(ParameterInfo parameter)
{
    var text = TypeText(parameter.ParameterType);
    if (!parameter.ParameterType.IsByRef || parameter.IsIn) return text;
    return parameter.IsOut ? $"^{text}" : $"&{text}";
}

// A parameter type by its metadata name, with `*` after a pointer's element and `~` after a span's: `*` alone for one
// that involves generics, which may take any argument, `@` alone for a delegate type that does, which alone of them
// takes a lambda or a method group, and `!` for another ref struct or a function pointer.
static string TypeText(Type type)
{
    if (type.IsByRef) type = type.GetElementType()!;
    if (type.IsPointer) return ElementText(type.GetElementType()!, "*");
    if (IsSpan(type)) return ElementText(type.GetGenericArguments()[0], "~");
    if (type.IsByRefLike || type.IsFunctionPointer) return "!";
    if (type.ContainsGenericParameters || type.IsGenericType)
        return typeof(Delegate).IsAssignableFrom(type) && !type.IsGenericParameter ? "@" : "*";
    if (type.IsArray) return ElementText(type.GetElementType()!, $"[{new string(',', type.GetArrayRank() - 1)}]");
    return type.FullName!;
}

// An element's text with a suffix, or `*` or `!` alone for an element that involves generics or is another ref struct.
static string ElementText(Type element, string suffix)
{
    var text = TypeText(element);
    return text switch
    {
        "*" or "!" => text,
        // An array or span of generic delegates takes no lambda itself.
        "@" => "*",
        _ => $"{text}{suffix}",
    };
}

static bool IsSpan(Type type) =>
    type.IsGenericType && type.GetGenericTypeDefinition() is var definition &&
    (definition == typeof(Span<>) || definition == typeof(ReadOnlySpan<>));
