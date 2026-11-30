/**
 * The declarations of the non-generic collections of `System.Collections`, in C# (see `systemSource.ts`). Members
 * without bodies are implemented natively (see `nativesNonGeneric.ts`).
 */
export const NON_GENERIC_COLLECTIONS_SOURCE = String.raw`
namespace System.Collections {
  public struct DictionaryEntry {
    private object _key;
    private object? _value;
    public DictionaryEntry(object key, object? value);
    public object Key { get; set; }
    public object? Value { get; set; }
    public void Deconstruct(out object key, out object? value);
    public override string ToString();
  }
  public interface IDictionaryEnumerator : IEnumerator {
    object Key { get; }
    object? Value { get; }
    DictionaryEntry Entry { get; }
  }

  public class ArrayList : IList, ICloneable {
    public ArrayList();
    public ArrayList(int capacity);
    public ArrayList(ICollection c);
    public virtual int Capacity { get; set; }
    public virtual int Count { get; }
    public virtual bool IsFixedSize { get; }
    public virtual bool IsReadOnly { get; }
    public virtual object? this[int index] { get; set; }
    public static ArrayList FixedSize(ArrayList list);
    public static ArrayList ReadOnly(ArrayList list);
    public static ArrayList Repeat(object? value, int count);
    public virtual int Add(object? value);
    public virtual void AddRange(ICollection c);
    public virtual int BinarySearch(object? value);
    public virtual int BinarySearch(object? value, IComparer? comparer);
    public virtual int BinarySearch(int index, int count, object? value, IComparer? comparer);
    public virtual void Clear();
    public virtual object Clone();
    public virtual bool Contains(object? item);
    public virtual void CopyTo(Array array);
    public virtual void CopyTo(Array array, int arrayIndex);
    public virtual IEnumerator GetEnumerator();
    public virtual ArrayList GetRange(int index, int count);
    public virtual int IndexOf(object? value);
    public virtual int IndexOf(object? value, int startIndex);
    public virtual int IndexOf(object? value, int startIndex, int count);
    public virtual void Insert(int index, object? value);
    public virtual void InsertRange(int index, ICollection c);
    public virtual int LastIndexOf(object? value);
    public virtual int LastIndexOf(object? value, int startIndex);
    public virtual int LastIndexOf(object? value, int startIndex, int count);
    public virtual void Remove(object? obj);
    public virtual void RemoveAt(int index);
    public virtual void RemoveRange(int index, int count);
    public virtual void Reverse();
    public virtual void Reverse(int index, int count);
    public virtual void SetRange(int index, ICollection c);
    public virtual void Sort();
    public virtual void Sort(IComparer? comparer);
    public virtual void Sort(int index, int count, IComparer? comparer);
    public virtual object?[] ToArray();
    public virtual Array ToArray(Type type);
    public virtual void TrimToSize();
    private class FixedSizeArrayList : ArrayList { }
    private class ReadOnlyArrayList : ArrayList { }
  }

  public class Hashtable : IDictionary, ICloneable {
    public Hashtable();
    public Hashtable(int capacity);
    public Hashtable(int capacity, float loadFactor);
    public Hashtable(IEqualityComparer? equalityComparer);
    public Hashtable(int capacity, IEqualityComparer? equalityComparer);
    public Hashtable(IDictionary d);
    public Hashtable(IDictionary d, IEqualityComparer? equalityComparer);
    public virtual int Count { get; }
    public virtual bool IsFixedSize { get; }
    public virtual bool IsReadOnly { get; }
    public virtual object? this[object key] { get; set; }
    public virtual ICollection Keys { get; }
    public virtual ICollection Values { get; }
    public virtual void Add(object key, object? value);
    public virtual void Clear();
    public virtual object Clone();
    public virtual bool Contains(object key);
    public virtual bool ContainsKey(object key);
    public virtual bool ContainsValue(object? value);
    public virtual IDictionaryEnumerator GetEnumerator();
    public virtual void Remove(object key);
    private sealed class KeyCollection : ICollection { public int Count { get; } public IEnumerator GetEnumerator(); }
    private sealed class ValueCollection : ICollection { public int Count { get; } public IEnumerator GetEnumerator(); }
    private sealed class HashtableEnumerator : IDictionaryEnumerator {
      public object Key { get; }
      public object? Value { get; }
      public DictionaryEntry Entry { get; }
      public object? Current { get; }
      public bool MoveNext();
      public void Reset();
    }
  }

  public class SortedList : IDictionary, ICloneable {
    public SortedList();
    public SortedList(int initialCapacity);
    public SortedList(IComparer? comparer);
    public SortedList(IComparer? comparer, int capacity);
    public SortedList(IDictionary d);
    public SortedList(IDictionary d, IComparer? comparer);
    public virtual int Capacity { get; set; }
    public virtual int Count { get; }
    public virtual bool IsFixedSize { get; }
    public virtual bool IsReadOnly { get; }
    public virtual object? this[object key] { get; set; }
    public virtual ICollection Keys { get; }
    public virtual ICollection Values { get; }
    public virtual void Add(object key, object? value);
    public virtual void Clear();
    public virtual object Clone();
    public virtual bool Contains(object key);
    public virtual bool ContainsKey(object key);
    public virtual bool ContainsValue(object? value);
    public virtual object? GetByIndex(int index);
    public virtual IDictionaryEnumerator GetEnumerator();
    public virtual object GetKey(int index);
    public virtual IList GetKeyList();
    public virtual IList GetValueList();
    public virtual int IndexOfKey(object key);
    public virtual int IndexOfValue(object? value);
    public virtual void Remove(object key);
    public virtual void RemoveAt(int index);
    public virtual void SetByIndex(int index, object? value);
    public virtual void TrimToSize();
    private sealed class SortedListEnumerator : IDictionaryEnumerator {
      public object Key { get; }
      public object? Value { get; }
      public DictionaryEntry Entry { get; }
      public object? Current { get; }
      public bool MoveNext();
      public void Reset();
    }
    private sealed class KeyList : IList {
      public int Count { get; }
      public bool IsFixedSize { get; }
      public bool IsReadOnly { get; }
      public object? this[int index] { get; set; }
      public int Add(object? key);
      public void Clear();
      public bool Contains(object? key);
      public IEnumerator GetEnumerator();
      public int IndexOf(object? key);
      public void Insert(int index, object? value);
      public void Remove(object? key);
      public void RemoveAt(int index);
    }
    private sealed class ValueList : IList {
      public int Count { get; }
      public bool IsFixedSize { get; }
      public bool IsReadOnly { get; }
      public object? this[int index] { get; set; }
      public int Add(object? key);
      public void Clear();
      public bool Contains(object? value);
      public IEnumerator GetEnumerator();
      public int IndexOf(object? value);
      public void Insert(int index, object? value);
      public void Remove(object? value);
      public void RemoveAt(int index);
    }
  }

  public class Queue : ICollection, ICloneable {
    public Queue();
    public Queue(int capacity);
    public Queue(int capacity, float growFactor);
    public Queue(ICollection col);
    public virtual int Count { get; }
    public virtual void Clear();
    public virtual object Clone();
    public virtual bool Contains(object? obj);
    public virtual void CopyTo(Array array, int index);
    public virtual object? Dequeue();
    public virtual void Enqueue(object? obj);
    public virtual IEnumerator GetEnumerator();
    public virtual object? Peek();
    public virtual object?[] ToArray();
    public virtual void TrimToSize();
  }

  public class Stack : ICollection, ICloneable {
    public Stack();
    public Stack(int initialCapacity);
    public Stack(ICollection col);
    public virtual int Count { get; }
    public virtual void Clear();
    public virtual object Clone();
    public virtual bool Contains(object? obj);
    public virtual void CopyTo(Array array, int index);
    public virtual IEnumerator GetEnumerator();
    public virtual object? Peek();
    public virtual object? Pop();
    public virtual void Push(object? obj);
    public virtual object?[] ToArray();
  }
}
`;
