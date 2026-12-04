/**
 * The declarations of `System.Collections.ObjectModel`'s extensible collections and the change notifications they
 * raise, in C# (see `systemSource.ts`). Members without bodies are implemented natively (see `nativesObjectModel.ts`).
 */
export const OBJECT_MODEL_SOURCE = String.raw`
namespace System.ComponentModel {
  public delegate void PropertyChangedEventHandler(object? sender, PropertyChangedEventArgs e);
  public interface INotifyPropertyChanged { event PropertyChangedEventHandler? PropertyChanged; }
  public class PropertyChangedEventArgs : EventArgs {
    public PropertyChangedEventArgs(string? propertyName);
    public virtual string? PropertyName { get; }
  }
}

namespace System.Collections.Specialized {
  public enum NotifyCollectionChangedAction { Add = 0, Remove = 1, Replace = 2, Move = 3, Reset = 4 }
  public delegate void NotifyCollectionChangedEventHandler(object? sender, NotifyCollectionChangedEventArgs e);
  public interface INotifyCollectionChanged { event NotifyCollectionChangedEventHandler? CollectionChanged; }
  public class NotifyCollectionChangedEventArgs : EventArgs {
    public NotifyCollectionChangedEventArgs(NotifyCollectionChangedAction action);
    public NotifyCollectionChangedEventArgs(NotifyCollectionChangedAction action, object? changedItem);
    public NotifyCollectionChangedEventArgs(NotifyCollectionChangedAction action, object? changedItem, int index);
    public NotifyCollectionChangedEventArgs(NotifyCollectionChangedAction action, object? newItem, object? oldItem);
    public NotifyCollectionChangedEventArgs(NotifyCollectionChangedAction action, object? newItem, object? oldItem, int index);
    public NotifyCollectionChangedEventArgs(NotifyCollectionChangedAction action, object? changedItem, int index, int oldIndex);
    public NotifyCollectionChangedEventArgs(NotifyCollectionChangedAction action, IList? changedItems);
    public NotifyCollectionChangedEventArgs(NotifyCollectionChangedAction action, IList? changedItems, int startingIndex);
    public NotifyCollectionChangedEventArgs(NotifyCollectionChangedAction action, IList newItems, IList oldItems);
    public NotifyCollectionChangedEventArgs(NotifyCollectionChangedAction action, IList newItems, IList oldItems, int startingIndex);
    public NotifyCollectionChangedEventArgs(NotifyCollectionChangedAction action, IList? changedItems, int index, int oldIndex);
    public NotifyCollectionChangedAction Action { get; }
    public IList? NewItems { get; }
    public IList? OldItems { get; }
    public int NewStartingIndex { get; }
    public int OldStartingIndex { get; }
  }
}

namespace System.Collections.ObjectModel {
  public class Collection<T> : IList<T>, IReadOnlyList<T>, System.Collections.IList {
    object? System.Collections.IList.this[int index] { get; set; }
    bool System.Collections.IList.IsFixedSize { get; }
    bool System.Collections.IList.IsReadOnly { get; }
    int System.Collections.IList.Add(object? value);
    bool System.Collections.IList.Contains(object? value);
    int System.Collections.IList.IndexOf(object? value);
    void System.Collections.IList.Insert(int index, object? value);
    void System.Collections.IList.Remove(object? value);
    public Collection();
    public Collection(IList<T> list);
    public int Count { get; }
    bool ICollection<T>.IsReadOnly { get; }
    public T this[int index] { get; set; }
    protected IList<T> Items { get; }
    public void Add(T item);
    public void Clear();
    public bool Contains(T item);
    public void CopyTo(T[] array, int index);
    public IEnumerator<T> GetEnumerator();
    public int IndexOf(T item);
    public void Insert(int index, T item);
    public bool Remove(T item);
    public void RemoveAt(int index);
    protected virtual void ClearItems();
    protected virtual void InsertItem(int index, T item);
    protected virtual void RemoveItem(int index);
    protected virtual void SetItem(int index, T item);
  }

  public class ObservableCollection<T> : Collection<T>, System.Collections.Specialized.INotifyCollectionChanged, System.ComponentModel.INotifyPropertyChanged {
    public ObservableCollection();
    public ObservableCollection(IEnumerable<T> collection);
    public ObservableCollection(List<T> list);
    public event System.Collections.Specialized.NotifyCollectionChangedEventHandler? CollectionChanged;
    protected event System.ComponentModel.PropertyChangedEventHandler? PropertyChanged;
    public void Move(int oldIndex, int newIndex);
    protected IDisposable BlockReentrancy();
    protected void CheckReentrancy();
    protected override void ClearItems();
    protected override void InsertItem(int index, T item);
    protected virtual void MoveItem(int oldIndex, int newIndex);
    protected virtual void OnCollectionChanged(System.Collections.Specialized.NotifyCollectionChangedEventArgs e);
    protected virtual void OnPropertyChanged(System.ComponentModel.PropertyChangedEventArgs e);
    protected override void RemoveItem(int index);
    protected override void SetItem(int index, T item);
    private sealed class SimpleMonitor : IDisposable { public void Dispose(); }
  }

  public abstract class KeyedCollection<TKey, TItem> : Collection<TItem> where TKey : notnull {
    protected KeyedCollection();
    protected KeyedCollection(IEqualityComparer<TKey>? comparer);
    protected KeyedCollection(IEqualityComparer<TKey>? comparer, int dictionaryCreationThreshold);
    public IEqualityComparer<TKey> Comparer { get; }
    protected IDictionary<TKey, TItem>? Dictionary { get; }
    public TItem this[TKey key] { get; }
    public bool Contains(TKey key);
    public bool Remove(TKey key);
    public bool TryGetValue(TKey key, out TItem item);
    protected void ChangeItemKey(TItem item, TKey newKey);
    protected abstract TKey GetKeyForItem(TItem item);
    protected override void ClearItems();
    protected override void InsertItem(int index, TItem item);
    protected override void RemoveItem(int index);
    protected override void SetItem(int index, TItem item);
  }

  public class ReadOnlyDictionary<TKey, TValue> : IDictionary<TKey, TValue>, IReadOnlyDictionary<TKey, TValue> where TKey : notnull {
    public ReadOnlyDictionary(IDictionary<TKey, TValue> dictionary);
    public static ReadOnlyDictionary<TKey, TValue> Empty { get; }
    public int Count { get; }
    bool ICollection<KeyValuePair<TKey, TValue>>.IsReadOnly { get; }
    public TValue this[TKey key] { get; private set; }
    public KeyCollection Keys { get; }
    public ValueCollection Values { get; }
    protected IDictionary<TKey, TValue> Dictionary { get; }
    public bool ContainsKey(TKey key);
    public IEnumerator<KeyValuePair<TKey, TValue>> GetEnumerator();
    public bool TryGetValue(TKey key, out TValue value);
    private void Add(TKey key, TValue value);
    private bool Remove(TKey key);
    private void Clear();
    private bool Contains(KeyValuePair<TKey, TValue> item);
    private void Add(KeyValuePair<TKey, TValue> item);
    private bool Remove(KeyValuePair<TKey, TValue> item);
    private void CopyTo(KeyValuePair<TKey, TValue>[] array, int index);
    public sealed class KeyCollection : ICollection<TKey>, IReadOnlyCollection<TKey> {
      public int Count { get; }
      bool ICollection<TKey>.IsReadOnly { get; }
      public void CopyTo(TKey[] array, int arrayIndex);
      public IEnumerator<TKey> GetEnumerator();
      private bool Contains(TKey item);
      private void Add(TKey item);
      private void Clear();
      private bool Remove(TKey item);
    }
    public sealed class ValueCollection : ICollection<TValue>, IReadOnlyCollection<TValue> {
      public int Count { get; }
      bool ICollection<TValue>.IsReadOnly { get; }
      public void CopyTo(TValue[] array, int arrayIndex);
      public IEnumerator<TValue> GetEnumerator();
      private bool Contains(TValue item);
      private void Add(TValue item);
      private void Clear();
      private bool Remove(TValue item);
    }
  }
}
`;
