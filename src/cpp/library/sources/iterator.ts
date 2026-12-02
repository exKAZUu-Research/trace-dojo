import type { LibrarySource } from '../librarySources';
import { TYPE_TRAITS } from './typeTraits';

/**
 * The stream, insert, and move iterators of `<iterator>`, as libc++ defines them. The streams are `char` streams only,
 * as the wide streams are unavailable.
 */
export const ITERATOR_ADAPTORS: LibrarySource = {
  names: [
    'ostream_iterator',
    'istream_iterator',
    'insert_iterator',
    'inserter',
    'front_insert_iterator',
    'front_inserter',
    'move_iterator',
    'make_move_iterator',
  ],
  uses: [TYPE_TRAITS],
  source: String.raw`
template <class T, class CharT = char>
  requires is_same_v<CharT, char>
class ostream_iterator {
  std::ostream* __stream;
  const char* __delimiter;

public:
  using value_type = void;
  using difference_type = long;
  using pointer = void;
  using reference = void;
  using char_type = char;
  using ostream_type = std::ostream;

  ostream_iterator(std::ostream& stream) : __stream(&stream), __delimiter(nullptr) {}
  ostream_iterator(std::ostream& stream, const char* delimiter) : __stream(&stream), __delimiter(delimiter) {}
  ostream_iterator& operator=(const T& value) {
    *__stream << value;
    if (__delimiter) *__stream << __delimiter;
    return *this;
  }
  ostream_iterator& operator*() { return *this; }
  ostream_iterator& operator++() { return *this; }
  ostream_iterator& operator++(int) { return *this; }
};

template <class T, class CharT = char>
  requires is_same_v<CharT, char>
class istream_iterator {
  std::istream* __stream = nullptr;
  T __value{};

public:
  using value_type = T;
  using difference_type = long;
  using pointer = const T*;
  using reference = const T&;
  using char_type = char;
  using istream_type = std::istream;

  constexpr istream_iterator() {}
  istream_iterator(std::istream& stream) : __stream(&stream) {
    if (!(*__stream >> __value)) __stream = nullptr;
  }
  const T& operator*() const { return __value; }
  const T* operator->() const { return &__value; }
  istream_iterator& operator++() {
    if (!(*__stream >> __value)) __stream = nullptr;
    return *this;
  }
  istream_iterator operator++(int) {
    istream_iterator old = *this;
    ++*this;
    return old;
  }
  friend bool operator==(const istream_iterator& a, const istream_iterator& b) { return a.__stream == b.__stream; }
  friend bool operator!=(const istream_iterator& a, const istream_iterator& b) { return a.__stream != b.__stream; }
};

template <class Container>
class insert_iterator {
protected:
  Container* container;
  typename Container::iterator iter;

public:
  using container_type = Container;
  using value_type = void;
  using difference_type = long;
  using pointer = void;
  using reference = void;

  insert_iterator(Container& x, typename Container::iterator i) : container(&x), iter(i) {}
  insert_iterator& operator=(const typename Container::value_type& value) {
    iter = container->insert(iter, value);
    ++iter;
    return *this;
  }
  insert_iterator& operator=(typename Container::value_type&& value) {
    iter = container->insert(iter, std::move(value));
    ++iter;
    return *this;
  }
  insert_iterator& operator*() { return *this; }
  insert_iterator& operator++() { return *this; }
  insert_iterator& operator++(int) { return *this; }
};
template <class Container>
insert_iterator<Container> inserter(Container& x, typename Container::iterator i) {
  return insert_iterator<Container>(x, i);
}

template <class Container>
class front_insert_iterator {
protected:
  Container* container;

public:
  using container_type = Container;
  using value_type = void;
  using difference_type = long;
  using pointer = void;
  using reference = void;

  explicit front_insert_iterator(Container& x) : container(&x) {}
  front_insert_iterator& operator=(const typename Container::value_type& value) {
    container->push_front(value);
    return *this;
  }
  front_insert_iterator& operator=(typename Container::value_type&& value) {
    container->push_front(std::move(value));
    return *this;
  }
  front_insert_iterator& operator*() { return *this; }
  front_insert_iterator& operator++() { return *this; }
  front_insert_iterator operator++(int) { return *this; }
};
template <class Container>
front_insert_iterator<Container> front_inserter(Container& x) {
  return front_insert_iterator<Container>(x);
}

template <class It>
class move_iterator {
  It current;
  using __base_reference = decltype(*declval<It&>());

public:
  using iterator_type = It;
  using value_type = remove_cvref_t<__base_reference>;
  using difference_type = long;
  using pointer = It;
  using reference = conditional_t<is_reference_v<__base_reference>, remove_reference_t<__base_reference>&&,
                                  __base_reference>;

  constexpr move_iterator() : current() {}
  constexpr explicit move_iterator(It it) : current(it) {}
  template <class U>
  constexpr move_iterator(const move_iterator<U>& other) : current(other.base()) {}
  constexpr const It& base() const& { return current; }
  constexpr reference operator*() const { return static_cast<reference>(*current); }
  constexpr reference operator[](difference_type n) const { return static_cast<reference>(current[n]); }
  constexpr move_iterator& operator++() {
    ++current;
    return *this;
  }
  constexpr move_iterator operator++(int) {
    move_iterator old = *this;
    ++current;
    return old;
  }
  constexpr move_iterator& operator--() {
    --current;
    return *this;
  }
  constexpr move_iterator operator--(int) {
    move_iterator old = *this;
    --current;
    return old;
  }
  constexpr move_iterator operator+(difference_type n) const { return move_iterator(current + n); }
  constexpr move_iterator operator-(difference_type n) const { return move_iterator(current - n); }
  constexpr move_iterator& operator+=(difference_type n) {
    current += n;
    return *this;
  }
  constexpr move_iterator& operator-=(difference_type n) {
    current -= n;
    return *this;
  }
};
template <class A, class B>
constexpr bool operator==(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() == b.base();
}
template <class A, class B>
constexpr bool operator!=(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() != b.base();
}
template <class A, class B>
constexpr bool operator<(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() < b.base();
}
template <class A, class B>
constexpr bool operator>(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() > b.base();
}
template <class A, class B>
constexpr bool operator<=(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() <= b.base();
}
template <class A, class B>
constexpr bool operator>=(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() >= b.base();
}
template <class A, class B>
constexpr auto operator-(const move_iterator<A>& a, const move_iterator<B>& b) {
  return a.base() - b.base();
}
template <class It>
constexpr move_iterator<It> operator+(typename move_iterator<It>::difference_type n, const move_iterator<It>& it) {
  return it + n;
}
template <class It>
constexpr move_iterator<It> make_move_iterator(It it) {
  return move_iterator<It>(it);
}
`,
};

/** The iterator category tags and `std::iterator_traits` of `<iterator>`, as libc++ defines them. */
export const ITERATOR_TRAITS: LibrarySource = {
  names: [
    'input_iterator_tag',
    'output_iterator_tag',
    'forward_iterator_tag',
    'bidirectional_iterator_tag',
    'random_access_iterator_tag',
    'contiguous_iterator_tag',
    'iterator_traits',
  ],
  uses: [TYPE_TRAITS],
  source: String.raw`
struct input_iterator_tag {};
struct output_iterator_tag {};
struct forward_iterator_tag : input_iterator_tag {};
struct bidirectional_iterator_tag : forward_iterator_tag {};
struct random_access_iterator_tag : bidirectional_iterator_tag {};
struct contiguous_iterator_tag : random_access_iterator_tag {};

template <class It, class = void>
struct __iterator_members {};
template <class It>
struct __iterator_members<It, void_t<typename It::iterator_category, typename It::value_type, typename It::difference_type>> {
  using iterator_category = typename It::iterator_category;
  using value_type = typename It::value_type;
  using difference_type = typename It::difference_type;
  using pointer = typename It::pointer;
  using reference = typename It::reference;
};
template <class It>
struct iterator_traits : __iterator_members<It, void> {};
template <class T>
struct iterator_traits<T*> {
  using iterator_category = random_access_iterator_tag;
  using value_type = remove_cv_t<T>;
  using difference_type = long;
  using pointer = T*;
  using reference = T&;
};
`,
};
