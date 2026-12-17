import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../core/network/api_client.dart';
import '../../l10n/app_localizations.dart';
import '../../models/notification_model.dart';

/// The signed-in user's in-app notifications, newest first, 30 a page.
class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  final List<NotificationModel> _items = [];
  int _page = 1;
  int _unread = 0;
  bool _hasMore = false;
  bool _loading = true;
  bool _loadingMore = false;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  List<NotificationModel> _parse(Object? data) {
    final list = data is Map ? data['data'] : null;
    if (list is! List) return const [];
    return list
        .whereType<Map>()
        .map((e) => NotificationModel.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  int _int(Object? v) => v is num ? v.toInt() : 0;

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await ApiClient.get(ApiConstants.notifications, queryParams: {'page': '1'});
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.isSuccess && res.data is Map) {
        final data = res.data as Map;
        _items
          ..clear()
          ..addAll(_parse(data));
        _page = 1;
        _unread = _int(data['unread']);
        _hasMore = data['hasMore'] == true;
      } else {
        _error = res.errorMessage ?? AppLocalizations.of(context).genericError;
      }
    });
  }

  Future<void> _loadMore() async {
    setState(() => _loadingMore = true);
    final res = await ApiClient.get(ApiConstants.notifications, queryParams: {'page': '${_page + 1}'});
    if (!mounted) return;
    setState(() {
      _loadingMore = false;
      if (res.isSuccess && res.data is Map) {
        final data = res.data as Map;
        final known = _items.map((n) => n.id).toSet();
        _items.addAll(_parse(data).where((n) => !known.contains(n.id)));
        _page = _int(data['page']) > 0 ? _int(data['page']) : _page + 1;
        _unread = _int(data['unread']);
        _hasMore = data['hasMore'] == true;
      } else {
        _show(res.errorMessage ?? AppLocalizations.of(context).genericError, error: true);
      }
    });
  }

  void _show(String message, {bool error = false}) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message), backgroundColor: error ? AppColors.error : null),
    );
  }

  Future<void> _markRead(NotificationModel item) async {
    if (!item.isUnread || _busy) return;
    setState(() => _busy = true);
    final res = await ApiClient.patch(ApiConstants.notificationRead(item.id));
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (res.isSuccess) {
        final i = _items.indexWhere((n) => n.id == item.id);
        if (i >= 0) _items[i] = _items[i].markedRead();
        _unread = _unread > 0 ? _unread - 1 : 0;
      }
    });
    if (!res.isSuccess) _show(res.errorMessage ?? AppLocalizations.of(context).genericError, error: true);
  }

  Future<void> _markAllRead() async {
    setState(() => _busy = true);
    final res = await ApiClient.post(ApiConstants.notificationsReadAll);
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (res.isSuccess) {
        for (var i = 0; i < _items.length; i++) {
          _items[i] = _items[i].markedRead();
        }
        _unread = 0;
      }
    });
    if (!res.isSuccess) _show(res.errorMessage ?? AppLocalizations.of(context).genericError, error: true);
  }

  /// The entry's page is on the web app; it opens in the browser.
  Future<void> _open(NotificationModel item) async {
    await _markRead(item);
    final link = item.link;
    if (link == null) return;
    var ok = false;
    try {
      ok = await launchUrl(Uri.parse('${ApiConstants.webBaseUrl}$link'), mode: LaunchMode.externalApplication);
    } catch (_) {
      ok = false;
    }
    if (!ok && mounted) _show(AppLocalizations.of(context).couldNotOpenLink, error: true);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final dates = MaterialLocalizations.of(context);

    Widget body;
    if (_loading) {
      body = const Center(child: CircularProgressIndicator(color: AppColors.primary));
    } else if (_error != null) {
      body = ListView(
        padding: const EdgeInsets.all(32),
        children: [
          Text(_error!, textAlign: TextAlign.center),
          const SizedBox(height: 12),
          Center(child: OutlinedButton(onPressed: _load, child: Text(l10n.refresh))),
        ],
      );
    } else if (_items.isEmpty) {
      body = ListView(
        padding: const EdgeInsets.all(32),
        children: [
          const Icon(Icons.notifications_none_rounded, size: 56, color: AppColors.textMuted),
          const SizedBox(height: 12),
          Text(l10n.notificationsEmpty,
              textAlign: TextAlign.center, style: const TextStyle(color: AppColors.textSecondary)),
        ],
      );
    } else {
      body = ListView.separated(
        padding: const EdgeInsets.all(16),
        itemCount: _items.length + 2,
        separatorBuilder: (_, __) => const SizedBox(height: 10),
        itemBuilder: (context, i) {
          if (i == 0) {
            return Text(
              l10n.notificationsUnread.replaceAll('{count}', '$_unread'),
              style: const TextStyle(color: AppColors.textSecondary, fontSize: 13),
            );
          }
          if (i == _items.length + 1) {
            if (!_hasMore) return const SizedBox.shrink();
            return Center(
              child: OutlinedButton(
                onPressed: _loadingMore ? null : _loadMore,
                child: _loadingMore
                    ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                    : Text(l10n.loadMore),
              ),
            );
          }
          final item = _items[i - 1];
          final created = item.createdAt?.toLocal();
          return Material(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(14),
            child: InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: () => item.link != null ? _open(item) : _markRead(item),
              child: Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: item.isUnread ? AppColors.primary : AppColors.cardBorder),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(top: 4, right: 10),
                      child: Icon(
                        item.isUnread ? Icons.circle : Icons.circle_outlined,
                        size: 10,
                        color: item.isUnread ? AppColors.primary : AppColors.textMuted,
                      ),
                    ),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            item.title,
                            style: TextStyle(
                              fontWeight: item.isUnread ? FontWeight.w700 : FontWeight.w600,
                              fontSize: 15,
                              color: AppColors.textPrimary,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(item.body, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13)),
                          if (created != null) ...[
                            const SizedBox(height: 6),
                            Text(
                              '${dates.formatMediumDate(created)} · ${dates.formatTimeOfDay(TimeOfDay.fromDateTime(created))}',
                              style: const TextStyle(color: AppColors.textMuted, fontSize: 12),
                            ),
                          ],
                        ],
                      ),
                    ),
                    if (item.isUnread)
                      IconButton(
                        tooltip: l10n.markAsRead,
                        icon: const Icon(Icons.done_rounded, size: 20),
                        onPressed: _busy ? null : () => _markRead(item),
                      ),
                  ],
                ),
              ),
            ),
          );
        },
      );
    }

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.notificationsTitle),
        actions: [
          IconButton(
            tooltip: l10n.markAllRead,
            icon: const Icon(Icons.done_all_rounded),
            onPressed: _busy || _unread == 0 ? null : _markAllRead,
          ),
        ],
      ),
      body: RefreshIndicator(onRefresh: _load, child: body),
    );
  }
}
