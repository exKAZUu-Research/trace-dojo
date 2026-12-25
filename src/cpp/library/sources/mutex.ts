import type { LibrarySource } from '../librarySources';
import { TUPLE } from './tuple';
import { UTILITY } from './utility';

/**
 * The mutexes of `<mutex>` and their locks. A program runs on one thread here, so locking never waits, and locking a
 * mutex the thread already holds, which C++ leaves undefined, stops the program.
 */
export const MUTEX: LibrarySource = {
  names: [
    'mutex',
    'recursive_mutex',
    'lock_guard',
    'unique_lock',
    'scoped_lock',
    'defer_lock_t',
    'try_to_lock_t',
    'adopt_lock_t',
    'defer_lock',
    'try_to_lock',
    'adopt_lock',
  ],
  uses: [TUPLE, UTILITY],
  source: String.raw`
struct defer_lock_t { explicit defer_lock_t() = default; };
struct try_to_lock_t { explicit try_to_lock_t() = default; };
struct adopt_lock_t { explicit adopt_lock_t() = default; };
inline constexpr defer_lock_t defer_lock{};
inline constexpr try_to_lock_t try_to_lock{};
inline constexpr adopt_lock_t adopt_lock{};

class mutex {
  // The padding gives the class the size of macOS's pthread_mutex_t.
  long __count = 0;
  long __padding[7] = {};

public:
  constexpr mutex() noexcept {}
  mutex(const mutex&) = delete;
  mutex& operator=(const mutex&) = delete;
  void lock() {
    if (__count > 0) std::__builtin_undefined("ロック中の std::mutex を、同じスレッドでもう一度ロックしました。");
    __count = 1;
  }
  bool try_lock() noexcept {
    if (__count > 0) std::__builtin_undefined("ロック中の std::mutex を、同じスレッドでもう一度ロックしました。");
    __count = 1;
    return true;
  }
  void unlock() noexcept {
    if (__count == 0) std::__builtin_undefined("ロックしていない std::mutex を unlock しました。");
    __count = 0;
  }
};

class recursive_mutex {
  long __count = 0;
  long __padding[7] = {};

public:
  recursive_mutex() {}
  recursive_mutex(const recursive_mutex&) = delete;
  recursive_mutex& operator=(const recursive_mutex&) = delete;
  void lock() { ++__count; }
  bool try_lock() noexcept {
    ++__count;
    return true;
  }
  void unlock() noexcept {
    if (__count == 0) std::__builtin_undefined("ロックしていない std::recursive_mutex を unlock しました。");
    --__count;
  }
};

template <class Mutex>
class lock_guard {
  Mutex& __mutex;

public:
  using mutex_type = Mutex;
  explicit lock_guard(Mutex& mutex) : __mutex(mutex) { __mutex.lock(); }
  lock_guard(Mutex& mutex, adopt_lock_t) : __mutex(mutex) {}
  lock_guard(const lock_guard&) = delete;
  lock_guard& operator=(const lock_guard&) = delete;
  ~lock_guard() { __mutex.unlock(); }
};

template <class... Mutexes>
class scoped_lock {
  tuple<Mutexes&...> __mutexes;

public:
  explicit scoped_lock(Mutexes&... mutexes) : __mutexes(mutexes...) { (mutexes.lock(), ...); }
  scoped_lock(const scoped_lock&) = delete;
  scoped_lock& operator=(const scoped_lock&) = delete;
  ~scoped_lock() {
    std::apply([](Mutexes&... mutexes) { (mutexes.unlock(), ...); }, __mutexes);
  }
};

template <class Mutex>
class unique_lock {
  Mutex* __mutex = nullptr;
  bool __owns = false;

public:
  using mutex_type = Mutex;
  unique_lock() noexcept {}
  explicit unique_lock(Mutex& mutex) : __mutex(&mutex) { lock(); }
  unique_lock(Mutex& mutex, defer_lock_t) noexcept : __mutex(&mutex) {}
  unique_lock(Mutex& mutex, try_to_lock_t) : __mutex(&mutex) { try_lock(); }
  unique_lock(Mutex& mutex, adopt_lock_t) : __mutex(&mutex), __owns(true) {}
  unique_lock(unique_lock&& other) noexcept : __mutex(other.__mutex), __owns(other.__owns) { other.release(); }
  unique_lock& operator=(unique_lock&& other) noexcept {
    if (__owns) __mutex->unlock();
    __mutex = other.__mutex;
    __owns = other.__owns;
    other.release();
    return *this;
  }
  ~unique_lock() {
    if (__owns) __mutex->unlock();
  }
  void lock() {
    __check();
    __mutex->lock();
    __owns = true;
  }
  bool try_lock() {
    __check();
    __owns = __mutex->try_lock();
    return __owns;
  }
  void unlock() {
    if (!__owns) std::__builtin_unsupported("ロックしていない std::unique_lock の unlock が投げる例外 std::system_error");
    __mutex->unlock();
    __owns = false;
  }
  void swap(unique_lock& other) noexcept {
    std::swap(__mutex, other.__mutex);
    std::swap(__owns, other.__owns);
  }
  Mutex* release() noexcept {
    __owns = false;
    return std::exchange(__mutex, nullptr);
  }
  Mutex* mutex() const noexcept { return __mutex; }
  bool owns_lock() const noexcept { return __owns; }
  explicit operator bool() const noexcept { return __owns; }

private:
  void __check() const {
    if (!__mutex || __owns)
      std::__builtin_unsupported("ロックできない std::unique_lock の lock が投げる例外 std::system_error");
  }
};
`,
};
