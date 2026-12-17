import 'dart:async';
import 'package:flutter/material.dart';
import '../core/constants/api_constants.dart';
import '../core/network/api_client.dart';
import '../models/course_model.dart';

/// A course category as GET /api/courses/categories returns it. [id] is empty for "All".
class CourseCategory {
  final String id;
  final String name;
  final String? slug;

  const CourseCategory({required this.id, required this.name, this.slug});

  static const all = CourseCategory(id: '', name: 'All');

  bool get isAll => id.isEmpty;
}

class CourseProvider extends ChangeNotifier {
  static const int pageSize = 20;

  List<CourseModel> _courses = [];
  List<EnrolledCourseModel> _enrolledCourses = [];
  List<CourseCategory> _categories = const [CourseCategory.all];
  CourseCategory _selectedCategory = CourseCategory.all;
  String _searchQuery = '';
  bool _isLoading = false;
  bool _isLoadingMore = false;
  bool _isLoadingEnrolled = false;
  int _page = 1;
  int _total = 0;
  int _requestSerial = 0;
  Timer? _searchDebounce;
  String? _error;

  List<CourseModel> get courses => _courses;
  List<EnrolledCourseModel> get enrolledCourses => _enrolledCourses;
  List<CourseCategory> get categories => _categories;
  CourseCategory get selectedCategory => _selectedCategory;
  String get searchQuery => _searchQuery;
  bool get isLoading => _isLoading;
  bool get isLoadingMore => _isLoadingMore;
  bool get isLoadingEnrolled => _isLoadingEnrolled;
  bool get hasMore => _courses.length < _total;
  String? get error => _error;

  /// The catalogue as the server filtered it (search and category are sent with the request).
  List<CourseModel> get filteredCourses => _courses;

  Map<String, dynamic> _query(int page) => {
        'page': page,
        'limit': pageSize,
        if (_searchQuery.trim().isNotEmpty) 'search': _searchQuery.trim(),
        if (!_selectedCategory.isAll)
          'category': _selectedCategory.slug ?? _selectedCategory.id,
      };

  /// Loads the first page of the catalogue for the current search and category.
  Future<void> fetchCourses() async {
    final serial = ++_requestSerial;
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final res = await ApiClient.get(ApiConstants.courses,
          queryParams: _query(1), requiresAuth: false);
      if (serial != _requestSerial) return;
      if (res.isSuccess && res.data != null) {
        _applyPage(res.data, 1, replace: true);
      } else {
        _error = res.errorMessage;
      }

      if (_categories.length <= 1) await _fetchCategories();
    } catch (e) {
      _error = 'Failed to load courses';
    } finally {
      if (serial == _requestSerial) {
        _isLoading = false;
        notifyListeners();
      }
    }
  }

  /// Loads the next page, when there is one.
  Future<void> loadMore() async {
    if (_isLoading || _isLoadingMore || !hasMore) return;
    final serial = _requestSerial;
    _isLoadingMore = true;
    notifyListeners();
    try {
      final res = await ApiClient.get(ApiConstants.courses,
          queryParams: _query(_page + 1), requiresAuth: false);
      if (serial != _requestSerial) return;
      if (res.isSuccess && res.data != null) {
        _applyPage(res.data, _page + 1, replace: false);
      } else {
        _error = res.errorMessage;
      }
    } finally {
      _isLoadingMore = false;
      notifyListeners();
    }
  }

  void _applyPage(dynamic data, int page, {required bool replace}) {
    final list = data is List ? data : (data is Map ? data['data'] : null);
    final parsed = (list is List ? list : const [])
        .whereType<Map>()
        .map((e) => CourseModel.fromJson(Map<String, dynamic>.from(e)))
        .toList();
    _courses = replace ? parsed : [..._courses, ...parsed];
    _page = page;
    final total = data is Map ? int.tryParse('${data['total']}') : null;
    _total = total ?? _courses.length;
  }

  Future<void> _fetchCategories() async {
    final catRes =
        await ApiClient.get(ApiConstants.categories, requiresAuth: false);
    if (catRes.isSuccess && catRes.data is List) {
      final cats = (catRes.data as List)
          .whereType<Map>()
          .map((e) => CourseCategory(
                id: e['id']?.toString() ?? '',
                name: e['name']?.toString() ?? '',
                slug: e['slug']?.toString(),
              ))
          .where((c) => c.id.isNotEmpty && c.name.isNotEmpty)
          .toList();
      _categories = [CourseCategory.all, ...cats];
    }
  }

  Future<void> fetchEnrolledCourses() async {
    _isLoadingEnrolled = true;
    notifyListeners();

    try {
      final res = await ApiClient.get(ApiConstants.myPurchases);
      if (res.isSuccess && res.data is List) {
        _enrolledCourses = (res.data as List)
            .whereType<Map>()
            .map((e) => EnrolledCourseModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
      }
    } catch (_) {
      // silent
    } finally {
      _isLoadingEnrolled = false;
      notifyListeners();
    }
  }

  Future<CourseModel?> fetchCourseDetail(String slugOrId) async {
    // Sent with the token when there is one, so owners get the lesson media.
    final res = await ApiClient.get(ApiConstants.courseDetail(slugOrId));
    if (res.isSuccess && res.data is Map) {
      return CourseModel.fromJson(Map<String, dynamic>.from(res.data as Map));
    }
    return null;
  }

  /// The purchase id when the signed-in user owns the course, otherwise null. A staff preview
  /// (the course's instructor or an admin) owns the course without a purchase: an empty string.
  Future<String?> checkPurchase(String courseId) async {
    final res = await ApiClient.get(ApiConstants.checkPurchase(courseId));
    if (res.isSuccess && res.data is Map && res.data['purchased'] == true) {
      return res.data['purchaseId']?.toString() ?? '';
    }
    return null;
  }

  /// The learner's progress through a course they own; null when they do not own it.
  Future<CourseProgressModel?> fetchCourseProgress(String courseId) async {
    final res = await ApiClient.get(ApiConstants.courseProgress(courseId));
    if (res.isSuccess && res.data is Map) {
      return CourseProgressModel.fromJson(
          Map<String, dynamic>.from(res.data as Map));
    }
    return null;
  }

  List<CourseModel> _wishlist = [];
  bool _isLoadingWishlist = false;

  List<CourseModel> get wishlist => _wishlist;
  bool get isLoadingWishlist => _isLoadingWishlist;

  bool isWishlisted(String courseId) => _wishlist.any((c) => c.id == courseId);

  Future<void> fetchWishlist() async {
    _isLoadingWishlist = true;
    notifyListeners();

    try {
      final res = await ApiClient.get(ApiConstants.myWishlist);
      if (res.isSuccess && res.data != null) {
        final list = res.data is List ? res.data : res.data['data'] ?? [];
        _wishlist = (list as List)
            .whereType<Map>()
            .map((e) => CourseModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
      }
    } catch (_) {
    } finally {
      _isLoadingWishlist = false;
      notifyListeners();
    }
  }

  /// Adds or removes the course; returns the server's error message when that failed.
  Future<String?> toggleWishlist(CourseModel course) async {
    final alreadyWishlisted = isWishlisted(course.id);
    if (alreadyWishlisted) {
      final index = _wishlist.indexWhere((c) => c.id == course.id);
      _wishlist.removeWhere((c) => c.id == course.id);
      notifyListeners();
      final res = await ApiClient.delete(ApiConstants.courseWishlist(course.id));
      if (!res.isSuccess) {
        _wishlist.insert(index.clamp(0, _wishlist.length), course);
        notifyListeners();
        return res.errorMessage ?? 'Could not remove the course';
      }
      return null;
    } else {
      _wishlist.add(course);
      notifyListeners();
      final res = await ApiClient.post(ApiConstants.courseWishlist(course.id));
      if (!res.isSuccess) {
        _wishlist.removeWhere((c) => c.id == course.id);
        notifyListeners();
        return res.errorMessage ?? 'Could not save the course';
      }
      return null;
    }
  }

  Future<bool> enrollFree(String courseId) async {
    final res = await ApiClient.post(ApiConstants.enrollFree(courseId));
    if (res.isSuccess) {
      await fetchEnrolledCourses();
      return true;
    }
    return false;
  }

  void setCategory(CourseCategory category) {
    if (category.id == _selectedCategory.id) return;
    _selectedCategory = category;
    fetchCourses();
  }

  /// Searches on the server once typing pauses.
  void setSearchQuery(String query) {
    _searchQuery = query;
    notifyListeners();
    _searchDebounce?.cancel();
    _searchDebounce =
        Timer(const Duration(milliseconds: 400), () => fetchCourses());
  }

  @override
  void dispose() {
    _searchDebounce?.cancel();
    super.dispose();
  }
}
