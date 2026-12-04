/**
 * The objects that `dynamic` binds members of as it runs: DynamicObject, whose subclasses bind the members they lack
 * through their `Try` methods. The internal indexer and method are what a late-bound member access, assignment, or call
 * of such an object binds to.
 */
export const DYNAMIC_SOURCE = String.raw`
namespace System.Dynamic {
  public interface IDynamicMetaObjectProvider { }
  public abstract class GetMemberBinder {
    public string Name { get; }
    public bool IgnoreCase { get; }
    public Type ReturnType { get; }
  }
  public abstract class SetMemberBinder {
    public string Name { get; }
    public bool IgnoreCase { get; }
    public Type ReturnType { get; }
  }
  public abstract class InvokeMemberBinder {
    public string Name { get; }
    public bool IgnoreCase { get; }
    public Type ReturnType { get; }
    public CallInfo CallInfo { get; }
  }
  public sealed class CallInfo {
    public CallInfo(int argCount, params string[] argNames);
    public int ArgumentCount { get; }
  }
  public class DynamicObject : IDynamicMetaObjectProvider {
    protected DynamicObject();
    public virtual bool TryGetMember(GetMemberBinder binder, out object? result);
    public virtual bool TrySetMember(SetMemberBinder binder, object? value);
    public virtual bool TryInvokeMember(InvokeMemberBinder binder, object?[]? args, out object? result);
    public virtual System.Collections.Generic.IEnumerable<string> GetDynamicMemberNames();
    internal dynamic this[string name, bool isMember] { get; set; }
    internal dynamic InvokeMember(string name, params object?[] args);
  }
}

namespace Microsoft.CSharp.RuntimeBinder {
  public sealed class CSharpGetMemberBinder : System.Dynamic.GetMemberBinder { }
  public sealed class CSharpSetMemberBinder : System.Dynamic.SetMemberBinder { }
  public sealed class CSharpInvokeMemberBinder : System.Dynamic.InvokeMemberBinder { }
}
`;
