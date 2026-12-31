import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';
import '../../core/constants/api_constants.dart';
import '../../core/constants/app_colors.dart';
import '../../l10n/app_localizations.dart';

/// What came back from a social sign-in: a one-time [code] to redeem, or an [error] reason
/// (oauth_failed, oauth_no_email, oauth_email_unverified, account_disabled).
class SocialSignInResult {
  final String? code;
  final String? error;
  const SocialSignInResult({this.code, this.error});
}

/// Runs a social sign-in (Microsoft, Apple) in a web view, the same server flow as the website.
///
/// The flow starts at the API with this app's random [verifier]. When the provider is done the API
/// redirects to its own /auth/oauth/app-complete?code=... (or the website's /login?error=...); the
/// web view stops there and hands the code back, which [AuthProvider.completeSocialSignIn] redeems
/// with the verifier.
class SocialSignInScreen extends StatefulWidget {
  final String provider;
  final String verifier;
  final String title;

  const SocialSignInScreen({
    super.key,
    required this.provider,
    required this.verifier,
    required this.title,
  });

  @override
  State<SocialSignInScreen> createState() => _SocialSignInScreenState();
}

class _SocialSignInScreenState extends State<SocialSignInScreen> {
  late final WebViewController _controller;
  int _progress = 0;
  bool _finished = false;

  @override
  void initState() {
    super.initState();
    final start = Uri.parse('${ApiConstants.baseUrl}${ApiConstants.oauthStart(widget.provider, widget.verifier)}');
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(AppColors.background)
      ..setNavigationDelegate(
        NavigationDelegate(
          onProgress: (progress) {
            if (mounted) setState(() => _progress = progress);
          },
          onNavigationRequest: (request) =>
              _handle(request.url) ? NavigationDecision.prevent : NavigationDecision.navigate,
          // Some platforms report server redirects only as a new page.
          onPageStarted: (url) => _handle(url),
          onUrlChange: (change) {
            final url = change.url;
            if (url != null) _handle(url);
          },
        ),
      )
      ..loadRequest(start);
  }

  /// True when [url] is the end of the flow (the API's app-complete page or the website's /login).
  bool _handle(String url) {
    final uri = Uri.tryParse(url);
    if (uri == null) return false;
    final path = uri.path.replaceAll(RegExp(r'/+$'), '');
    SocialSignInResult? result;
    if (path.endsWith('/oauth/app-complete')) {
      final code = uri.queryParameters['code'];
      result = code != null && code.isNotEmpty
          ? SocialSignInResult(code: code)
          : const SocialSignInResult(error: 'oauth_failed');
    } else if (path.endsWith('/login') && uri.queryParameters.containsKey('error')) {
      result = SocialSignInResult(error: uri.queryParameters['error']);
    }
    if (result == null) return false;
    _finish(result);
    return true;
  }

  void _finish(SocialSignInResult result) {
    if (_finished) return;
    _finished = true;
    if (mounted) Navigator.of(context).pop(result);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.title),
        leading: IconButton(
          icon: const Icon(Icons.close),
          tooltip: MaterialLocalizations.of(context).closeButtonTooltip,
          onPressed: () => Navigator.of(context).pop(),
        ),
      ),
      body: Stack(
        children: [
          WebViewWidget(controller: _controller),
          if (_progress < 100)
            LinearProgressIndicator(
              value: _progress / 100,
              backgroundColor: Colors.transparent,
              color: AppColors.primaryLight,
              semanticsLabel: l10n.signIn,
            ),
        ],
      ),
    );
  }
}
