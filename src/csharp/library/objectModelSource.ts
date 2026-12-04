/**
 * The declaration of `System.Collections.ObjectModel`'s ReadOnlyDictionary, in C# (see `systemSource.ts`). Members
 * without bodies are implemented natively (see `nativesReadOnlyDictionary.ts`).
 */
export const OBJECT_MODEL_SOURCE = String.raw`
namespace System.Collections.ObjectModel {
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
