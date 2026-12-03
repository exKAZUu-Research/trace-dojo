#include <iostream>
#include <type_traits>
#include <string>
struct A { virtual ~A() {} };
struct B : A {};
struct E {};
union U { int i; };
enum class C { X };
struct NoDestroy { ~NoDestroy() = delete; };
struct DefaultedDestructor { int x; ~DefaultedDestructor() = default; };
struct DeletedCopy { int x; DeletedCopy(const DeletedCopy&) = delete; };
struct WrittenDestructor { int x; ~WrittenDestructor() {} };
struct Getter { int get() const { return 1; } };
class Hidden { ~Hidden() {} };
template <class T>
std::enable_if_t<std::is_integral_v<T>, const char*> kind(T) { return "integral"; }
template <class T>
std::enable_if_t<std::is_floating_point_v<T>, const char*> kind(T) { return "floating"; }
template <class T, std::enable_if_t<std::is_integral_v<T>, int> = 0>
const char* sort(T) { return "integral"; }
template <class T, std::enable_if_t<std::is_floating_point_v<T>, int> = 0>
const char* sort(T) { return "floating"; }
template <class T, std::enable_if_t<std::is_integral_v<T>, bool> = true>
int halve(T);
template <class U, std::enable_if_t<std::is_integral_v<U>, bool>>
int halve(U x) { return x / 2; }
template <class T>
const char* tag(T, std::enable_if_t<std::is_integral_v<T>, int>) { return "integral"; }
template <class T>
const char* tag(T, std::enable_if_t<std::is_floating_point_v<T>, long>) { return "floating"; }
template <class T>
auto difference(T a, std::make_signed_t<T> b) { return a - b; }
template <class T>
struct Bytes {
  static constexpr auto value = sizeof(T);
  static constexpr auto twice = value * 2;
};
template <class T>
const char* describe() {
  if constexpr (std::is_pointer_v<T>) return "pointer";
  else if constexpr (std::is_same_v<T, std::string>) return "string";
  else return "other";
}
struct StaticLambda { static constexpr auto next = [](int x) { return x + 1; }; };
struct VirtualBase {};
struct VirtualDerived : virtual VirtualBase {};
struct HoldsVirtual {
  VirtualDerived d;
};
struct AbstractShape {
  virtual double area() const = 0;
};
int main() {
  std::cout << std::is_trivially_copyable_v<VirtualDerived> << std::is_trivially_copyable_v<HoldsVirtual> << "\n";
  std::cout << std::is_copy_constructible_v<AbstractShape> << std::is_constructible_v<AbstractShape, AbstractShape&>
            << std::is_copy_assignable_v<AbstractShape> << "\n";
  std::cout << std::boolalpha;
  std::cout << std::is_same<int, int>::value << std::is_same_v<int, long> << "\n";
  std::cout << std::is_integral_v<char> << std::is_integral_v<double> << std::is_floating_point<float>::value << "\n";
  std::cout << kind(3) << " " << kind(2.5) << " " << sort(3) << " " << sort(2.5) << " " << halve(9) << "\n";
  std::cout << describe<int*>() << " " << describe<std::string>() << " " << describe<int>() << "\n";
  std::cout << std::is_same_v<std::remove_reference_t<int&>, int> << std::is_same_v<std::decay_t<const int&>, int>
            << std::is_same_v<std::decay_t<int[3]>, int*> << "\n";
  std::cout << std::is_base_of_v<A, B> << std::is_base_of_v<B, A> << std::is_polymorphic_v<A> << std::is_class_v<U>
            << std::is_union_v<U> << std::is_enum_v<C> << std::is_empty_v<E> << "\n";
  std::cout << std::is_convertible_v<int, double> << std::is_convertible_v<std::string, int> << "\n";
  std::cout << std::is_same_v<std::common_type_t<int, double>, double> << std::is_signed_v<int>
            << std::is_unsigned_v<unsigned> << std::is_const_v<const int> << "\n";
  std::cout << std::is_same_v<std::conditional_t<true, int, double>, int> << std::rank_v<int[2][3]>
            << std::extent_v<int[2][3], 1> << "\n";
  std::cout << std::is_same_v<std::make_unsigned_t<int>, unsigned> << std::is_default_constructible_v<std::string>
            << std::is_copy_constructible_v<std::string> << std::is_trivially_copyable_v<E> << "\n";
  std::cout << std::is_trivially_copyable_v<DefaultedDestructor> << std::is_trivially_copyable_v<DeletedCopy>
            << std::is_trivially_copyable_v<WrittenDestructor> << "\n";
  std::cout << std::is_copy_assignable_v<int> << std::is_assignable_v<int&, double> << std::is_assignable_v<int, int>
            << std::is_move_assignable_v<std::string> << std::is_copy_assignable_v<const int> << "\n";
  std::cout << std::is_destructible_v<NoDestroy> << std::is_destructible_v<Hidden> << std::is_destructible_v<A>
            << std::is_destructible_v<int[]> << "\n";
  std::cout << std::conjunction_v<std::is_integral<int>, std::is_signed<int>>
            << std::conjunction_v<std::is_integral<int>, std::is_signed<unsigned>> << std::conjunction_v<>
            << std::disjunction_v<std::false_type, std::true_type> << std::disjunction_v<>
            << std::negation_v<std::is_pointer<int>> << " "
            << std::disjunction<std::integral_constant<int, 0>, std::integral_constant<int, 7>>::value << "\n";
  std::integral_constant<int, 5> five;
  std::cout << five() << " " << decltype(five)::value << " " << std::true_type::value << "\n";
  static_assert(std::is_arithmetic_v<int>);
  std::cout << std::is_invocable_v<decltype(&Getter::get), const Getter&> << std::is_invocable_r_v<void, void (*)()>
            << std::is_same_v<std::invoke_result_t<decltype(&Getter::get), const Getter&>, int> << "\n";
  std::cout << Bytes<double>::value << " " << Bytes<char>::twice << " "
            << std::is_same_v<decltype(Bytes<int>::value), const std::size_t> << "\n";
  std::cout << StaticLambda::next(2) << "\n";
  std::cout << std::is_convertible_v<int, void> << std::is_convertible_v<void, void> << std::is_convertible_v<int&, void> << "\n";
  std::cout << tag(1, 0) << " " << tag(1.5, 0L) << " " << difference(5u, 2) << "\n";
}
